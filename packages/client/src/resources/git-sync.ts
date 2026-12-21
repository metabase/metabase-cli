import { z } from "zod";

import { Collection } from "../domain/collection";
import {
  isSyncTaskTerminal,
  type SyncBranchCreated,
  SyncConnectionTested,
  type SyncDirtyItem,
  syncDirtyItemSchema,
  SyncExportPreflight,
  type SyncExportResult,
  type SyncImportResult,
  type SyncRefusal,
  type SyncRemoteChanges,
  syncRemoteChangesSchema,
  SyncSettingsUpdateResult,
  type SyncStashResult,
  RemoteSyncState,
  type SyncTask,
  syncTaskSchema,
  type SyncType,
  syncUnsyncedDependencySchema,
} from "../domain/git-sync";
import { SessionProperties, sessionPropertiesSchema } from "../domain/session-properties";
import { Worktree } from "../domain/worktree";
import { ConfigError, isNonInterruptFailure, PermissionError } from "../errors";
import { errorBodyJson } from "../http/error-body";
import {
  BAD_REQUEST_STATUS,
  CONFLICT_STATUS,
  FORBIDDEN_STATUS,
  HttpError,
  NOT_FOUND_STATUS,
  SyncRefusedError,
} from "../http/errors";
import { type RequestOptions, type Transport, withSecrets } from "../http/transport";
import type { ListResult } from "../list";
import { checkSchedule, type PollOptions, pollUntil } from "../poll";
import { combineAborts } from "../signal";
import { CapabilityError } from "../version/capability-error";
import type { Features } from "../version/features";
import { profileFromProperties, readByProfile } from "../version/probe";
import type { ServerProfile } from "../version/profile";
import { explainer } from "../version/refusal";
import { worktreeFailure } from "../version/requirement-check";

import { listCollectionsAs } from "./collection";
import { fetchOptionalParsed } from "./optional-parsed";

// The sync scope is decided from three fields of every collection on the instance, so it reads them
// through a projection: a collection whose `type`, `namespace` or `authority_level` carries a value
// outside `Collection`'s pinned enums is still one this answer has to account for.
export const SyncScopeCollection = Collection.pick({
  id: true,
  name: true,
  is_remote_synced: true,
}).strip();
export type SyncScopeCollection = z.infer<typeof SyncScopeCollection>;

const SyncDirtyFlag = z.object({ is_dirty: z.boolean() });

const SyncBranchList = z.object({ items: z.array(z.string()) });

const SyncImportStarted = z.object({
  status: z.literal("success"),
  task_id: z.number().int().positive().nullable(),
  message: z.string().nullable().optional(),
});

const SyncExportStarted = z.object({
  message: z.string(),
  task_id: z.number().int().positive(),
});

const SyncBranchCreatedWire = z.object({
  status: z.literal("success"),
  message: z.string(),
});

const SyncStashStarted = z.object({
  status: z.literal("success"),
  message: z.string(),
  task_id: z.number().int().positive(),
});

// A setting read by its `remote-sync-*` name: a server with `gitSyncSettingNames` reads that name as
// its `git-sync-*` setting, and one without knows no `git-sync-*` name.
const RemoteSyncSetting = z.string().nullable();

// The bodies of the refusals git-sync marks as its own. Each carries the server's stack trace beside
// these keys, and a server hiding stack traces answers a bare message instead, which reads as no
// refusal of these.
const DirtyRefusalBody = z.object({ conflicts: z.literal(true) });

const UnsyncedDependenciesBody = z.object({
  "error-code": z.literal("unsynced-dependencies"),
  unsynced_dependencies: z.array(syncUnsyncedDependencySchema),
});

const BranchMismatchBody = z.object({
  branch_mismatch: z.literal(true),
  current_branch: z.string().nullable(),
});

// The setting's own `/api/setting` read answers nothing for a branch set by environment variable
// (read from the environment on 60 and later), while the session properties carry every setting's
// effective value, and carry a setting only when the caller may read it: an absent key is "not
// readable", a null one "unset". They are read as a probe, so the features a branch read, an
// import or an export judges by that same answer, and a refusal's explanation that follows, need
// no request of their own.
const GitSyncBranchProperty = SessionProperties.extend({
  "git-sync-branch": z.string().nullable().optional(),
});
type GitSyncBranchProperty = z.infer<typeof GitSyncBranchProperty>;
type BranchSetting = GitSyncBranchProperty["git-sync-branch"];

const GitSyncBranchRead = readByProfile((features) =>
  sessionPropertiesSchema(GitSyncBranchProperty, features),
);

// The setting is the main app's in every worktree, and every worktree but the main app tracks its
// branch on its own row. A server with `remoteSyncWorktrees` names the worktree the caller checked
// out on the current user. Depending on the server, the main app is a null worktree or its own
// `is_default` row, whose `branch` is empty whatever the setting says, so the main app's branch is
// always the setting.
const WorktreeBranch = Worktree.pick({ branch: true, is_default: true }).strip();
type WorktreeBranch = z.infer<typeof WorktreeBranch>;
const CheckedOutWorktree = z.object({
  is_superuser: z.boolean(),
  worktree: WorktreeBranch.nullable(),
});

function worktreeBranch(worktree: WorktreeBranch | null, mainApp: BranchSetting): BranchSetting {
  return worktree === null || worktree.is_default ? mainApp : worktree.branch;
}

// Absent when the caller may not read the setting, null when no remote is configured.
const GitSyncUrlProperty = SessionProperties.extend({
  "git-sync-url": z.string().nullable().optional(),
});

const GitSyncUrlRead = readByProfile((features) =>
  sessionPropertiesSchema(GitSyncUrlProperty, features),
);

// Every user may read whether a remote is configured, and the sync type; a server without the
// remote-sync module carries neither key. From v66 a license without remote sync answers the first
// as null.
const GitSyncStateProperty = GitSyncBranchProperty.extend({
  "git-sync-enabled": z.boolean().nullable().optional(),
  "git-sync-type": RemoteSyncState.shape.sync_type.optional(),
});
type GitSyncStateProperty = z.infer<typeof GitSyncStateProperty>;

const GitSyncStateRead = readByProfile((features) =>
  sessionPropertiesSchema(GitSyncStateProperty, features),
);

type GitSyncSetting = "branch" | "enabled" | "type";

// The name the server with `features` gives a git-sync setting, so a message names the one the
// caller can look up there.
function settingName(setting: GitSyncSetting, features: Features): string {
  const prefix = features.gitSyncSettingNames ? "git-sync" : "remote-sync";
  return `${prefix}-${setting}`;
}

function branchUnreadableMessage(features: Features): string {
  return `the ${settingName("branch", features)} setting is not readable: only admins see it`;
}

function branchUnsetMessage(features: Features): string {
  return `git-sync tracks no branch: the ${settingName("branch", features)} setting is unset`;
}

function syncStateAbsentMessage(features: Features): string {
  return `the ${settingName("enabled", features)} and ${settingName("type", features)} settings are absent: the server has no remote-sync module`;
}

// The remote-sync settings are admin-readable only, and unregistered on servers without the
// remote-sync module; both answers mean "no usable remote", not a failure of the caller's request.
function isRemoteUnreadable(error: unknown): boolean {
  if (!(error instanceof HttpError)) {
    return false;
  }
  return error.status === FORBIDDEN_STATUS || error.status === NOT_FOUND_STATUS;
}

// Presence of `wait` is the choice to block: the schedule is the caller's, the terminal condition
// is the server's.
export interface SyncWaitParams {
  wait?: PollOptions<SyncTask | null> | undefined;
}

export interface SyncRemoteChangesParams {
  "force-refresh"?: boolean | undefined;
}

export interface SyncImportParams extends SyncWaitParams {
  branch?: string | undefined;
  force?: boolean | undefined;
  merge?: boolean | undefined;
  expected_branch?: string | undefined;
}

export interface SyncExportParams extends SyncWaitParams {
  branch?: string | undefined;
  message?: string | undefined;
  force?: boolean | undefined;
  merge?: boolean | undefined;
}

export interface SyncExportPreflightParams {
  branch: string;
}

export interface SyncStashParams extends SyncWaitParams {
  new_branch: string;
  message: string;
}

// A URL or token left out is the saved one, and so is the masked form of the token the server shows.
// A server with `gitSyncSettingNames` reads each key as its `git-sync-*` setting, and one without
// knows no `git-sync-*` name.
export interface SyncTestConnectionParams {
  "remote-sync-url"?: string | null | undefined;
  "remote-sync-token"?: string | null | undefined;
}

export interface SyncCreateBranchParams {
  name: string;
}

// The token is sensitive, so the server shows it masked, and keeps the stored token when an
// update carries that masked form back. A server with `gitSyncSettingNames` reads the
// `remote-sync-*` key of each of its `git-sync-*` settings as that setting, and one without knows no
// `git-sync-*` name.
export interface SyncSettingsUpdateParams {
  "remote-sync-url"?: string | null | undefined;
  "remote-sync-token"?: string | null | undefined;
  "remote-sync-type"?: SyncType | null | undefined;
  "remote-sync-branch"?: string | null | undefined;
  "remote-sync-auto-import"?: boolean | null | undefined;
  "remote-sync-transforms"?: boolean | null | undefined;
  /** Collection id to whether it is git-synced. */
  collections?: Record<number, boolean> | null | undefined;
}

// The call a refusal answered. A 400 marked `conflicts` refuses an import on changes not yet pushed,
// while an export answers the same mark (through 62) when the remote branch moved since the last
// sync, which is no dirty refusal.
type RefusedCall = "import" | "export" | "settings";

export function gitSyncResource(transport: Transport) {
  const { explain, refuse, refuseAfterReading } = explainer(transport, "gitSync");

  // The request's failure as `SyncRefusedError` when the server marked it as a git-sync refusal, and
  // unchanged otherwise.
  async function readingRefusal<T>(
    request: Promise<T>,
    call: RefusedCall,
    options: RequestOptions,
  ): Promise<T> {
    try {
      return await request;
    } catch (error) {
      if (!(error instanceof HttpError)) {
        throw error;
      }
      const refusal = await refusalOf(error, call, options);
      throw refusal === null ? error : new SyncRefusedError(error, refusal);
    }
  }

  // Read off the whole body's JSON, not the text the error keeps: a refusal naming many items runs
  // past what is kept, and cut there it would parse to nothing.
  async function refusalOf(
    error: HttpError,
    call: RefusedCall,
    options: RequestOptions,
  ): Promise<SyncRefusal | null> {
    const body = errorBodyJson(error);
    if (error.status === CONFLICT_STATUS) {
      const mismatch = BranchMismatchBody.safeParse(body);
      return mismatch.success
        ? { kind: "branch-mismatch", current_branch: mismatch.data.current_branch }
        : null;
    }
    if (error.status !== BAD_REQUEST_STATUS) {
      return null;
    }
    const unsynced = UnsyncedDependenciesBody.safeParse(body);
    if (unsynced.success) {
      return {
        kind: "unsynced-dependencies",
        unsynced_dependencies: unsynced.data.unsynced_dependencies,
      };
    }
    if (call !== "import") {
      return null;
    }
    return DirtyRefusalBody.safeParse(body).success ? dirtyRefusal(body, options) : null;
  }

  // The changes a dirty import's refusal names, read by the shape of the server that sent them. When
  // that shape cannot be had or does not match, the refusal is left as the server's bare answer.
  async function dirtyRefusal(body: unknown, options: RequestOptions): Promise<SyncRefusal | null> {
    let features: Features;
    try {
      features = (await transport.server(options)).features;
    } catch (failure) {
      if (isNonInterruptFailure(failure) || transport.refusedByGuard(failure)) {
        return null;
      }
      throw failure;
    }
    if (!features.remoteSyncImportNamesDirtyObjects) {
      return { kind: "dirty", dirty_objects: null };
    }
    const named = z.object({ dirty_objects: z.array(syncDirtyItemSchema(features)) });
    const read = named.safeParse(body);
    return read.success ? { kind: "dirty", dirty_objects: read.data.dirty_objects } : null;
  }

  /** Get the running or most recently finished sync task, or null when the server has none. */
  async function currentTask(options: RequestOptions = {}): Promise<SyncTask | null> {
    const { features } = await transport.server(options);
    return fetchOptionalParsed(
      transport,
      "/api/ee/remote-sync/current-task",
      syncTaskSchema(features),
      options,
    );
  }

  /**
   * Request cancellation of the running sync task, and answer it in the state that left it. Some
   * servers end the task at once; others mark it `cancelled` and leave it `running` until its
   * worker next reports, so a caller that needs it ended waits for the task.
   */
  async function cancelTask(options: RequestOptions = {}): Promise<SyncTask> {
    const { features } = await transport.server(options);
    return transport.requestParsed(
      syncTaskSchema(features),
      "/api/ee/remote-sync/current-task/cancel",
      { ...options, method: "POST" },
    );
  }

  /** Whether Metabase holds content changes the remote has not been told about. */
  async function isDirty(options: RequestOptions = {}): Promise<boolean> {
    const flag = await transport.requestParsed(SyncDirtyFlag, "/api/ee/remote-sync/is-dirty", {
      ...options,
    });
    return flag.is_dirty;
  }

  /** List the objects whose local state differs from the remote. */
  async function dirty(options: RequestOptions = {}): Promise<ListResult<SyncDirtyItem>> {
    const { features } = await transport.server(options);
    const list = z.object({ dirty: z.array(syncDirtyItemSchema(features)) });
    const response = await transport.requestParsed(list, "/api/ee/remote-sync/dirty", options);
    return { data: response.dirty, total: null };
  }

  /**
   * Compare the tracked remote branch against what Metabase last synced. A server with
   * `remoteSyncChangesCache` caches the comparison, and `force-refresh` re-reads the remote instead;
   * one without it reads the remote on every call and drops the key, so every answer is fresh.
   */
  async function hasRemoteChanges(
    params: SyncRemoteChangesParams = {},
    options: RequestOptions = {},
  ): Promise<SyncRemoteChanges> {
    const { features } = await transport.server(options);
    return transport.requestParsed(
      syncRemoteChangesSchema(features),
      "/api/ee/remote-sync/has-remote-changes",
      { ...options, query: { "force-refresh": params["force-refresh"] } },
    );
  }

  /**
   * Import content from the remote into Metabase. The endpoint queues a task and returns at once;
   * pass `wait` to poll that task until it reaches a terminal status. A server already up to date
   * answers no task id, and there is then nothing to poll. A server that guards the tracked branch
   * refuses with 409 when `expected_branch` disagrees with the setting; left out, it is the tracked
   * branch as read just before the request, on every server with remote sync. A server with
   * `remoteSyncImportRequiresBranchAssertion` also requires it, so there the request is refused
   * before the wire when the setting is unset or hidden from the caller; any other server gets none
   * when there is none to read. `merge` folds the remote's changes into local content by a
   * three-way merge and keeps un-pushed local changes, where a plain import refuses on a dirty
   * instance.
   */
  async function importFromRemote(
    params: SyncImportParams = {},
    options: RequestOptions = {},
  ): Promise<SyncImportResult> {
    checkSchedule(params.wait);
    const expectedBranch = await expectedBranchFor(params.expected_branch, options);
    await requireMerge(params.merge, options);
    const request = transport.requestParsed(SyncImportStarted, "/api/ee/remote-sync/import", {
      ...options,
      method: "POST",
      body: {
        branch: params.branch,
        force: params.force,
        merge: params.merge,
        expected_branch: expectedBranch,
      },
    });
    const started = await readingRefusal(request, "import", options);
    const message = started.message ?? null;
    if (params.wait === undefined || started.task_id === null) {
      return { message, task_id: started.task_id };
    }
    return { message, task_id: started.task_id, final: await settle(params.wait, options) };
  }

  // The import's assertion when the caller named none: the tracked branch, sent on every server
  // with remote sync, since one without the guard ignores it.
  async function expectedBranchFor(
    given: string | undefined,
    options: RequestOptions,
  ): Promise<string | undefined> {
    if (given !== undefined) {
      return given;
    }
    return importAssertion(await readTrackedBranch(options));
  }

  // The export's branch when the caller named none: the tracked one, only for a server that guards
  // it. An older server reads the setting itself in the same request and takes an export's branch
  // as a switch, so naming one read a moment earlier would undo a switch another admin made in
  // between.
  async function exportBranchFor(
    given: string | undefined,
    options: RequestOptions,
  ): Promise<string | undefined> {
    if (given !== undefined) {
      return given;
    }
    return exportBranch(await readTrackedBranch(options));
  }

  // The features are judged by the profile this same read describes, and the merge check that
  // follows finds this probe or a later one settled or in flight, so neither costs a request.
  async function readTrackedBranch(options: RequestOptions): Promise<TrackedBranchRead> {
    const properties = await transport.probe(GitSyncBranchRead, options);
    const profile = profileFromProperties(properties);
    return { tracked: await branchIn(properties, profile, options), features: profile.features };
  }

  // The branch tracked where the request works: the worktree the client names, or, naming none, the
  // one an admin checked out, which the server then works in, else the main app. A checkout that
  // changes before the request is caught by the server's own check of the branch it is sent. A
  // caller who cannot read the setting is no admin, and only an admin works in a worktree.
  async function branchIn(
    properties: GitSyncBranchProperty,
    profile: ServerProfile,
    options: RequestOptions,
  ): Promise<BranchSetting> {
    const mainApp = properties["git-sync-branch"];
    const choice = transport.worktree;
    if (mainApp === undefined || choice === "main") {
      return mainApp;
    }
    if (!profile.features.remoteSyncWorktrees) {
      const failure = choice === null ? null : worktreeFailure(profile);
      if (failure !== null) {
        transport.refuseBeforeSending(new CapabilityError(failure));
      }
      return mainApp;
    }
    if (choice === null) {
      const user = await transport.requestParsed(CheckedOutWorktree, "/api/user/current", {
        ...options,
      });
      return user.is_superuser ? worktreeBranch(user.worktree, mainApp) : mainApp;
    }
    const worktree = await transport.requestParsed(
      WorktreeBranch,
      `/api/ee/remote-sync/worktree/${choice}`,
      { ...options },
    );
    return worktreeBranch(worktree, mainApp);
  }

  // An import or export before `remoteSyncMerge` ignores `merge` and runs a plain one, which on a
  // dirty instance or a moved remote is the very outcome the merge was asked to avoid.
  async function requireMerge(merge: boolean | undefined, options: RequestOptions): Promise<void> {
    if (merge === true) {
      await transport.requireFeatures(["remoteSyncMerge"], options);
    }
  }

  /**
   * Export Metabase's content to the remote. The endpoint queues a task and returns at once; pass
   * `wait` to poll that task until it reaches a terminal status. A server that guards the tracked
   * branch refuses with 409 when `branch` is not the tracked one; left out, it is the tracked
   * branch as read just before the request, and the request is refused before the wire when the
   * setting is unset or hidden from the caller. A server without the guard exports to a named
   * `branch` and tracks it from then on; left out, it gets none and exports to its own. When the
   * remote has moved past the last sync, a plain export ends in a `conflict` task where `merge` is
   * available, and is refused with 400 before any task elsewhere; `merge` folds the remote's
   * changes in by a three-way merge instead, and `force` overwrites them.
   */
  async function exportToRemote(
    params: SyncExportParams = {},
    options: RequestOptions = {},
  ): Promise<SyncExportResult> {
    checkSchedule(params.wait);
    const branchName = await exportBranchFor(params.branch, options);
    await requireMerge(params.merge, options);
    const request = transport.requestParsed(SyncExportStarted, "/api/ee/remote-sync/export", {
      ...options,
      method: "POST",
      body: {
        branch: branchName,
        message: params.message,
        force: params.force,
        merge: params.merge,
      },
    });
    const started = await readingRefusal(request, "export", options);
    const accepted = {
      message: started.message,
      task_id: started.task_id,
      branch: branchName ?? null,
    };
    if (params.wait === undefined) {
      return accepted;
    }
    return { ...accepted, final: await settle(params.wait, options) };
  }

  /**
   * Preview what exporting to `branch` would do against the live remote, without writing: whether
   * the remote has moved on, whether a merge would apply cleanly, which entities conflict, and what
   * a force push would discard. `branch` must be the one git-sync tracks; the server answers 409
   * otherwise.
   */
  async function exportPreflight(
    params: SyncExportPreflightParams,
    options: RequestOptions = {},
  ): Promise<SyncExportPreflight> {
    const request = transport.requestParsed(
      SyncExportPreflight,
      "/api/ee/remote-sync/export-preflight",
      { ...options, query: { branch: params.branch } },
    );
    return readingRefusal(request, "export", options);
  }

  /**
   * Export Metabase's current content to a branch the remote does not have yet, and track it once
   * the export succeeds. A server with `remoteSyncStashFromLastSync` starts the branch at the last
   * synced commit; an older one starts it at the tracked branch's tip, so its export is refused, or
   * ends in `conflict`, once the remote has moved past the last sync. The endpoint queues a task and
   * returns at once; pass `wait` to poll that task to a terminal status.
   */
  async function stash(
    params: SyncStashParams,
    options: RequestOptions = {},
  ): Promise<SyncStashResult> {
    checkSchedule(params.wait);
    const started = await transport.requestParsed(SyncStashStarted, "/api/ee/remote-sync/stash", {
      ...options,
      method: "POST",
      body: { new_branch: params.new_branch, message: params.message },
    });
    if (params.wait === undefined) {
      return { status: started.status, message: started.message, task_id: started.task_id };
    }
    return {
      status: started.status,
      message: started.message,
      task_id: started.task_id,
      final: await settle(params.wait, options),
    };
  }

  /** List the branches the configured remote carries. */
  async function branches(options: RequestOptions = {}): Promise<ListResult<string>> {
    const response = await transport.requestParsed(SyncBranchList, "/api/ee/remote-sync/branches", {
      ...options,
    });
    return { data: response.items, total: null };
  }

  /**
   * Create the branch `name` on the remote, refused with 400 when it exists. Nothing is exported to
   * it. A server with `remoteSyncCreateBranchSwitchesBranch` starts it at the last synced commit, or
   * at the tracked branch's tip when nothing has synced yet, and makes it the tracked branch; a newer
   * one starts it at the tip of the branch the main app tracks, whichever worktree the request works
   * in, and leaves git-sync tracking that branch. The answer's `tracked` says which happened.
   */
  async function createBranch(
    params: SyncCreateBranchParams,
    options: RequestOptions = {},
  ): Promise<SyncBranchCreated> {
    // The answer does not say whether the server switched, and a profile cached before an upgrade
    // across 66 would say it wrongly.
    const { features } = await transport.verifiedServer(options);
    const created = await transport.requestParsed(
      SyncBranchCreatedWire,
      "/api/ee/remote-sync/create-branch",
      { ...options, method: "POST", body: { name: params.name } },
    );
    return {
      branch: params.name,
      message: created.message,
      tracked: features.remoteSyncCreateBranchSwitchesBranch,
    };
  }

  /**
   * Check that the remote answers to the saved URL and token, or to those given, without saving
   * them. Admin only. A remote that cannot be reached, a URL the server does not take, or a remote
   * that is not set up is refused with 400, carrying the server's reason, with the token given
   * masked where it quotes it.
   */
  async function testConnection(
    params: SyncTestConnectionParams = {},
    options: RequestOptions = {},
  ): Promise<SyncConnectionTested> {
    return transport.requestParsed(SyncConnectionTested, "/api/ee/remote-sync/test-connection", {
      ...withSecrets(options, [params["remote-sync-token"]]),
      method: "POST",
      readOnly: true,
      body: params,
    });
  }

  /**
   * Mark one collection as git-synced, or unmark it. The server cascades the flag to descendants
   * by location prefix, and may queue an import task to bring the instance in line with the
   * remote. A server with `remoteSyncFlagsTopLevelOnly` refuses with 400 a collection that is not
   * top-level or is personal, and unmarking the Library, which always syncs there. A server without
   * `remoteSyncCollectionsOnlyUpdate` validates every settings update as a remote configuration and
   * fails one naming no remote, after it has applied the flag, so it is sent the remote's URL and
   * its token as the server shows it, which it checks against the remote and keeps as they are, or
   * a blank URL when no remote is configured, which clears the remote settings that are already
   * empty. An error masks that token where the server's answer quotes it.
   */
  async function setCollectionSynced(
    collectionId: number,
    synced: boolean,
    options: RequestOptions = {},
  ): Promise<SyncSettingsUpdateResult> {
    const body = await settingsUpdateBody({ [collectionId]: synced }, options);
    return putSettings(body, options);
  }

  async function settingsUpdateBody(
    collections: Record<number, boolean>,
    options: RequestOptions,
  ): Promise<SyncSettingsUpdateParams> {
    const { features } = await transport.server(options);
    if (features.remoteSyncCollectionsOnlyUpdate) {
      return { collections };
    }
    const properties = await transport.probe(GitSyncUrlRead, options);
    const url = properties["git-sync-url"];
    // Hidden from a caller who is not an admin, whose update the server refuses before reading it.
    if (url === undefined) {
      return { collections };
    }
    if (url === null) {
      return { collections, "remote-sync-url": "" };
    }
    const token = await fetchOptionalParsed(
      transport,
      "/api/setting/remote-sync-token",
      RemoteSyncSetting,
      options,
    );
    if (token === null) {
      return { collections, "remote-sync-url": url };
    }
    return { collections, "remote-sync-url": url, "remote-sync-token": token };
  }

  /**
   * Configure the remote, the sync direction, the tracked branch, whether remote changes are
   * imported on their own, whether transforms are synced, and which collections are synced; a key
   * left out keeps its value. Admin only. A blank URL clears the remote. Send `remote-sync-url`
   * with the token, the direction or the branch: most servers check such an update against the URL
   * it carries and refuse it with 400 without one, and a server without
   * `remoteSyncCollectionsOnlyUpdate` checks every update that way. A read-write instance that
   * tracks a branch may refuse another `remote-sync-branch` with 400, leaving the switch to an
   * import of that branch. The server refuses with 400 while a sync task runs; one without
   * `remoteSyncCollectionsOnlyUpdate` saves the settings first and refuses only the import it would
   * start. On an instance left read-only the update starts an import, whose task id the answer
   * carries. An error masks the token given where the server's answer quotes it.
   */
  async function updateSettings(
    params: SyncSettingsUpdateParams,
    options: RequestOptions = {},
  ): Promise<SyncSettingsUpdateResult> {
    // A server without the setting, Metabase 58 and every one from v66, drops the key unread and
    // answers as if it had never been sent.
    if (params["remote-sync-transforms"] !== undefined) {
      await transport.requireFeatures(["remoteSyncTransformsSetting"], options);
    }
    return putSettings(params, options);
  }

  async function putSettings(
    body: SyncSettingsUpdateParams,
    options: RequestOptions,
  ): Promise<SyncSettingsUpdateResult> {
    const request = transport.requestParsed(
      SyncSettingsUpdateResult,
      "/api/ee/remote-sync/settings",
      { ...withSecrets(options, [body["remote-sync-token"]]), method: "PUT", body },
    );
    return readingRefusal(request, "settings", options);
  }

  /** The collections currently in git-sync's scope. */
  async function syncedCollections(
    options: RequestOptions = {},
  ): Promise<ListResult<SyncScopeCollection>> {
    const data = await listCollectionsAs(transport, SyncScopeCollection, options);
    return { data: data.filter((entry) => entry.is_remote_synced === true), total: null };
  }

  /** The remote's URL, or null when none is configured or the caller may not read it. */
  async function remoteUrl(options: RequestOptions = {}): Promise<string | null> {
    try {
      const url = await fetchOptionalParsed(
        transport,
        "/api/setting/remote-sync-url",
        RemoteSyncSetting,
        options,
      );
      return url === "" ? null : url;
    } catch (error) {
      if (isRemoteUnreadable(error)) {
        return null;
      }
      throw error;
    }
  }

  /**
   * The branch git-sync tracks in the worktree the client works in, or null when none is
   * configured. Refuses when the server has no remote sync or the caller may not read the setting
   * (it is admin-only), rather than reading either as unset.
   */
  async function branch(
    properties: GitSyncBranchProperty,
    options: RequestOptions,
  ): Promise<string | null> {
    const profile = profileFromProperties(properties);
    const tracked = await branchIn(properties, profile, options);
    if (tracked === undefined) {
      throw new PermissionError(branchUnreadableMessage(profile.features));
    }
    return tracked;
  }

  /**
   * Whether a remote is configured, through the settings or the environment, the direction the
   * instance syncs in, which is `read-only` until an admin sets it, and the branch it tracks, read
   * as `branch` reads it. The remote's URL is visible to admins only and absent when the environment sets
   * it, so `configured` is read from its own setting. Refused like `branch` when the caller may not
   * read the branch, and on a server without the remote-sync module.
   */
  async function remote(
    properties: GitSyncStateProperty,
    options: RequestOptions,
  ): Promise<RemoteSyncState> {
    const tracked = await branch(properties, options);
    const configured = properties["git-sync-enabled"];
    const syncType = properties["git-sync-type"];
    if (configured === undefined || configured === null || syncType === undefined) {
      throw new ConfigError(syncStateAbsentMessage(profileFromProperties(properties).features));
    }
    return { configured, sync_type: syncType, branch: tracked };
  }

  /**
   * The branch git-sync tracks in the worktree the client works in, refused when none is configured, the server has no remote sync, or
   * the caller may not read it.
   */
  async function trackedBranch(
    properties: GitSyncBranchProperty,
    options: RequestOptions,
  ): Promise<string> {
    const tracked = await branch(properties, options);
    if (tracked === null) {
      throw new ConfigError(branchUnsetMessage(profileFromProperties(properties).features));
    }
    return tracked;
  }

  /**
   * Poll the current task until it reaches a terminal status. A server with no task at all
   * answers null, which is terminal in the same sense: nothing further will happen.
   */
  async function waitForTask(
    wait: PollOptions<SyncTask | null>,
    options: RequestOptions = {},
  ): Promise<SyncTask | null> {
    return settle(wait, options);
  }

  async function settle(
    wait: PollOptions<SyncTask | null>,
    options: RequestOptions,
  ): Promise<SyncTask | null> {
    return pollUntil(
      async (signal) => currentTask({ ...options, signal }),
      (task) => task === null || isSyncTaskTerminal(task.status),
      { ...wait, signal: combineAborts(wait.signal, options.signal, transport.signal) },
    );
  }

  return {
    currentTask: explain("currentTask", currentTask),
    cancelTask: explain("cancelTask", cancelTask),
    isDirty: explain("isDirty", isDirty),
    dirty: explain("dirty", dirty),
    hasRemoteChanges: explain("hasRemoteChanges", hasRemoteChanges),
    import: explain("import", importFromRemote),
    export: explain("export", exportToRemote),
    exportPreflight: explain("exportPreflight", exportPreflight),
    stash: explain("stash", stash),
    branches: explain("branches", branches),
    createBranch: explain("createBranch", createBranch),
    testConnection: explain("testConnection", testConnection),
    setCollectionSynced: explain("setCollectionSynced", setCollectionSynced),
    updateSettings: explain("updateSettings", updateSettings),
    // A server without remote sync lists its collections with `is_remote_synced` false, which would
    // read as an empty sync scope rather than as a server with no git-sync at all.
    syncedCollections: refuse("syncedCollections", syncedCollections),
    remoteUrl,
    // An EE server without the remote_sync token still shows its admin the setting, which would
    // read as a branch git-sync tracks. The refusal judges the profile the setting's read settles,
    // so it costs no request of its own.
    branch: refuseAfterReading("branch", GitSyncBranchRead, branch),
    remote: refuseAfterReading("remote", GitSyncStateRead, remote),
    trackedBranch: refuseAfterReading("trackedBranch", GitSyncBranchRead, trackedBranch),
    waitForTask: explain("waitForTask", waitForTask),
  };
}

// The tracked branch as one read of the session properties found it, beside the features of the
// server that answered.
interface TrackedBranchRead {
  tracked: BranchSetting;
  features: Features;
}

// Only a server requiring the assertion rejects an import without it, so only there is an unset or
// unreadable setting refused before the wire.
function importAssertion(read: TrackedBranchRead): string | undefined {
  if (!read.features.remoteSync) {
    return undefined;
  }
  if (read.features.remoteSyncImportRequiresBranchAssertion) {
    return requiredBranch(read);
  }
  return typeof read.tracked === "string" ? read.tracked : undefined;
}

function exportBranch(read: TrackedBranchRead): string | undefined {
  if (!read.features.remoteSync || !read.features.remoteSyncBranchGuard) {
    return undefined;
  }
  return requiredBranch(read);
}

// A server guarding the branch requires it, so an unset setting, or one hidden from a caller who
// is not an admin, is refused before the wire.
function requiredBranch(read: TrackedBranchRead): string {
  if (typeof read.tracked === "string") {
    return read.tracked;
  }
  if (read.tracked === null) {
    throw new ConfigError(branchUnsetMessage(read.features));
  }
  throw new PermissionError(branchUnreadableMessage(read.features));
}
