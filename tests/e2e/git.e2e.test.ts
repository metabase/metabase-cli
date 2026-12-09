import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { parseJson } from "@metabase/client/json";

import { CurrentTaskResult } from "../../packages/cli/src/commands/git/current-task";
import { SyncDirtyListEnvelope } from "../../packages/cli/src/commands/git/dirty";
import { IsDirtyResult } from "../../packages/cli/src/commands/git/is-dirty";
import { SyncStatus } from "../../packages/cli/src/commands/git/status";
import { WaitResult } from "../../packages/cli/src/commands/git/wait";
import { CommandHelpEntry } from "../../packages/cli/src/runtime/command-help";
import { readBootstrap, type E2EBootstrap, type ServerIdentity } from "./bootstrap-data";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { seedProbedProfile, UNREACHABLE_SEED_MESSAGE } from "./seed-profile";
import { SEEDED } from "./seed/seeded";
import { requirementFailure, requireServer, requireServerWithout, serverHas } from "./server-gate";

const REMOTE_SYNC_REFUSAL =
  "This operation requires the 'remote_sync' premium feature (not enabled on this server).";
const DOWNGRADE_REMEDY = "Or install an `@metabase/cli` release that targets this server.";

// The bootstrap's Library on a server that creates it synced, listed in name order.
const SYNCED_LIBRARY = [
  { id: SEEDED.libraryDataCollectionId, name: "Data" },
  { id: expect.any(Number), name: "Library" },
  { id: expect.any(Number), name: "Metrics" },
];

const skipReason = requireServer("git › git-sync e2e against EE git-sync endpoints", [
  "remoteSync",
]);
const remoteChangesSkipReason = requireServer(
  "git › has-remote-changes against a licensed server with the remote-changes route",
  ["remoteSyncRemoteChanges"],
);
const preflightSkipReason = requireServer(
  "git › export-preflight against a licensed server with the preflight route",
  ["remoteSyncExportPreflight"],
);
const branchGuardSkipReason = requireServer(
  "git › export refuses an unset branch on a server guarding it",
  ["remoteSyncBranchGuard"],
);
const importAssertionSkipReason = requireServer(
  "git › import refuses an unset branch on a server requiring the assertion",
  ["remoteSyncImportRequiresBranchAssertion"],
);
const preflightGap = requirementFailure(["remoteSyncExportPreflight"]);
const remoteSyncGap = requirementFailure(["remoteSync"]);
const withoutRemoteSyncSkipReason = requireServerWithout(
  "git › import and export against a server without remote sync",
  ["remoteSync"],
);
const withoutPreflightSkipReason = requireServerWithout(
  "git › export-preflight against a server without the preflight route",
  ["remoteSyncExportPreflight"],
);

// The refusal of an unset tracked branch names the setting by the name the server gives it.
function branchUnsetMessage(): string {
  return serverHas("gitSyncSettingNames")
    ? "git-sync tracks no branch: the git-sync-branch setting is unset"
    : "git-sync tracks no branch: the remote-sync-branch setting is unset";
}

function olderServerRefusal(serverTag: string): string {
  return `This operation requires Metabase v63+ (this server is ${serverTag}). Upgrade Metabase to use it.\n${DOWNGRADE_REMEDY}`;
}

function preflightLiveRefusal(server: ServerIdentity): string {
  if (preflightGap?.reason !== "version-too-old") {
    return REMOTE_SYNC_REFUSAL;
  }
  if (server.version === null) {
    throw new Error("a server with no parsed version is placed past the window, never below it");
  }
  return olderServerRefusal(server.version.tag);
}

describe("git-sync arg validation e2e (no Metabase contact required)", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function makeIsolatedConfigHome(): Promise<string> {
    const dir = await mkTempConfigHome();
    tempDirs.push(dir);
    return dir;
  }

  it("wait with non-integer --timeout fails fast with ConfigError before any network call", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "wait", "--timeout", "abc", "--json"],
      configHome,
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid timeout: "abc" (expected integer)');
    expect(result.stdout).toBe("");
  });

  it("wait with non-integer --interval fails fast with ConfigError before any network call", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "wait", "--interval", "xyz", "--json"],
      configHome,
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid interval: "xyz" (expected integer)');
    expect(result.stdout).toBe("");
  });

  it("stash with whitespace-only --new-branch fails with ConfigError", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "stash", "--new-branch", "   ", "--json"],
      configHome,
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe("invalid new-branch: must not be blank");
    expect(result.stdout).toBe("");
  });

  it("stash with whitespace-only --message fails with ConfigError", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "stash", "--new-branch", "wip", "--message", "   ", "--json"],
      configHome,
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe("invalid message: must not be blank");
    expect(result.stdout).toBe("");
  });

  it("create-branch with whitespace-only positional fails with ConfigError", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "create-branch", "   ", "--json"],
      configHome,
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe("invalid name: branch name must not be blank");
    expect(result.stdout).toBe("");
  });

  it("add-collection with non-integer positional fails with ConfigError", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "add-collection", "abc", "--json"],
      configHome,
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid id: "abc" (expected integer)');
    expect(result.stdout).toBe("");
  });

  it("add-collection with zero positional fails with ConfigError", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "add-collection", "0", "--json"],
      configHome,
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe("invalid id: 0 (must be ≥ 1)");
    expect(result.stdout).toBe("");
  });

  it("remove-collection with negative positional fails with ConfigError", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "remove-collection", "--json", "--", "-3"],
      configHome,
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe("invalid id: -3 (must be ≥ 1)");
    expect(result.stdout).toBe("");
  });

  it("export-preflight asks the server itself rather than a cached probe without remote sync", async () => {
    const configHome = await makeIsolatedConfigHome();
    await seedProbedProfile(configHome, 64);

    const result = await runCli({ args: ["git", "export-preflight", "--json"], configHome });

    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("network");
    expect(cliErrorMessage(result.stderr)).toBe(UNREACHABLE_SEED_MESSAGE);
    expect(result.stdout).toBe("");
  });

  it("export-preflight asks the server itself rather than a cached probe older than the route", async () => {
    const configHome = await makeIsolatedConfigHome();
    await seedProbedProfile(configHome, 62);

    const result = await runCli({ args: ["git", "export-preflight", "--json"], configHome });

    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("network");
    expect(cliErrorMessage(result.stderr)).toBe(UNREACHABLE_SEED_MESSAGE);
    expect(result.stdout).toBe("");
  });

  it("git-sync runs the git command and warns on stderr that the name is deprecated", async () => {
    const result = await runCli({
      args: ["git-sync", "wait", "--help", "--json"],
      configHome: await makeIsolatedConfigHome(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stderr).toBe("warning: mb git-sync is deprecated; use mb git instead\n");
    const entry = parseJson(result.stdout, CommandHelpEntry, { source: "--help --json" });
    expect(entry.command).toBe("git wait");
  });

  it("help --json reports the preflight feature and the branch read behind export-preflight", async () => {
    const result = await runCli({
      args: ["git", "export-preflight", "--help", "--json"],
      configHome: await makeIsolatedConfigHome(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const entry = parseJson(result.stdout, CommandHelpEntry, { source: "--help --json" });
    expect(entry.requires).toEqual({
      methods: ["gitSync.exportPreflight", "gitSync.trackedBranch"],
      features: ["remoteSyncExportPreflight", "remoteSync"],
    });
  });
});

// A server without remote sync shows no tracked branch, so the CLI sends the import or export without
// one and the server's own refusal, explained by a fresh probe, names what is missing.
describe.skipIf(withoutRemoteSyncSkipReason !== null)(
  "git-sync import and export against a server without remote sync",
  () => {
    let bootstrap: E2EBootstrap;
    const tempDirs: string[] = [];

    beforeAll(async () => {
      bootstrap = await readBootstrap();
    });

    afterEach(async () => {
      await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
    });

    async function makeIsolatedConfigHome(): Promise<string> {
      const dir = await mkTempConfigHome();
      tempDirs.push(dir);
      return dir;
    }

    function liveRefusal(): string {
      if (remoteSyncGap === null) {
        throw new Error("this lane runs only on a server without remote sync");
      }
      return remoteSyncGap.reason === "version-too-old"
        ? `${remoteSyncGap.detail}\n${DOWNGRADE_REMEDY}`
        : remoteSyncGap.detail;
    }

    it.each([["import"], ["export"]])(
      "%s is sent and the server's refusal names the missing feature (exit 2)",
      async (verb) => {
        const result = await runCli({
          args: ["git", verb, "--no-wait", "--json"],
          configHome: await makeIsolatedConfigHome(),
          env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey },
        });

        expect(result.exitCode).toBe(2);
        expect(cliErrorCategory(result.stderr)).toBe("capability");
        expect(cliErrorMessage(result.stderr)).toBe(liveRefusal());
        expect(result.stdout).toBe("");
      },
    );
  },
);

describe.skipIf(withoutPreflightSkipReason !== null)(
  "git-sync export-preflight capability gate against a server without the preflight route",
  () => {
    let bootstrap: E2EBootstrap;
    const tempDirs: string[] = [];

    beforeAll(async () => {
      bootstrap = await readBootstrap();
    });

    afterEach(async () => {
      await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
    });

    async function makeIsolatedConfigHome(): Promise<string> {
      const dir = await mkTempConfigHome();
      tempDirs.push(dir);
      return dir;
    }

    it("export-preflight refuses with CapabilityError (exit 2) after a live probe", async () => {
      const result = await runCli({
        args: ["git", "export-preflight", "--branch", "main", "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey },
      });

      expect(result.exitCode).toBe(2);
      expect(cliErrorCategory(result.stderr)).toBe("capability");
      expect(cliErrorMessage(result.stderr)).toBe(preflightLiveRefusal(bootstrap.server));
      expect(result.stdout).toBe("");
    });
  },
);

describe.skipIf(preflightSkipReason !== null)(
  "git › export-preflight against a licensed server with the preflight route",
  () => {
    let bootstrap: E2EBootstrap;
    const tempDirs: string[] = [];

    beforeAll(async () => {
      bootstrap = await readBootstrap();
    });

    afterEach(async () => {
      await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
    });

    async function makeIsolatedConfigHome(): Promise<string> {
      const dir = await mkTempConfigHome();
      tempDirs.push(dir);
      return dir;
    }

    async function runPreflight(...args: string[]) {
      return runCli({
        args: ["git", "export-preflight", ...args, "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey },
      });
    }

    it("refuses with ConfigError when no branch is tracked and none is passed", async () => {
      const result = await runPreflight();

      expect(result.exitCode).toBe(2);
      expect(cliErrorCategory(result.stderr)).toBe("config");
      expect(cliErrorMessage(result.stderr)).toBe(branchUnsetMessage());
      expect(result.stdout).toBe("");
    });

    it("surfaces the server's 400 message when a branch is passed but git-sync is not configured", async () => {
      const result = await runPreflight("--branch", "main");

      expect(result.exitCode).toBe(1);
      expect(cliErrorCategory(result.stderr)).toBe("http");
      expect(result.stdout).toBe("");
    });
  },
);

describe.skipIf(skipReason !== null)("git-sync e2e against EE git-sync endpoints", () => {
  let bootstrap: E2EBootstrap;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function makeIsolatedConfigHome(): Promise<string> {
    const dir = await mkTempConfigHome();
    tempDirs.push(dir);
    return dir;
  }

  function authEnv(): Record<string, string> {
    return {
      MB_URL: bootstrap.baseUrl,
      MB_API_KEY: bootstrap.adminApiKey,
    };
  }

  it("current-task returns the idle marker when no sync has ever run", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "current-task", "--json"],
      configHome,
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, CurrentTaskResult)).toEqual({ status: "idle" });
  });

  it("is-dirty reports false when no synced collections exist", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "is-dirty", "--json"],
      configHome,
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, IsDirtyResult)).toEqual({ is_dirty: false });
  });

  it("dirty returns an empty list envelope when nothing is dirty", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "dirty", "--json"],
      configHome,
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, SyncDirtyListEnvelope)).toEqual({
      data: [],
      returned: 0,
      offset: 0,
      total: 0,
      has_more: false,
      next_offset: null,
    });
  });

  it("status rolls up remote_configured (false), sync_type (read-only), branch (null), is_dirty (false), and current_task (null)", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "status", "--json"],
      configHome,
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, SyncStatus)).toEqual({
      remote_configured: false,
      sync_type: "read-only",
      branch: null,
      is_dirty: false,
      current_task: null,
      synced_collections: serverHas("libraryCreatedSynced") ? SYNCED_LIBRARY : [],
    });
  });

  it("wait exits successfully with the idle marker when no task is running", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "wait", "--json"],
      configHome,
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, WaitResult)).toEqual({ status: "idle" });
  });

  it.skipIf(importAssertionSkipReason !== null)(
    "import without git-sync configured refuses before the request, having read the unset branch",
    async () => {
      const configHome = await makeIsolatedConfigHome();
      const result = await runCli({
        args: ["git", "import", "--no-wait", "--json"],
        configHome,
        env: authEnv(),
      });

      expect(result.exitCode).toBe(2);
      expect(cliErrorCategory(result.stderr)).toBe("config");
      expect(cliErrorMessage(result.stderr)).toBe(branchUnsetMessage());
      expect(result.stdout).toBe("");
    },
  );

  it.skipIf(branchGuardSkipReason !== null)(
    "export without git-sync configured refuses before the request, having read the unset branch",
    async () => {
      const configHome = await makeIsolatedConfigHome();
      const result = await runCli({
        args: ["git", "export", "--no-wait", "--json"],
        configHome,
        env: authEnv(),
      });

      expect(result.exitCode).toBe(2);
      expect(cliErrorCategory(result.stderr)).toBe("config");
      expect(cliErrorMessage(result.stderr)).toBe(branchUnsetMessage());
      expect(result.stdout).toBe("");
    },
  );

  it.skipIf(remoteChangesSkipReason !== null)(
    "has-remote-changes without git-sync configured surfaces the server's 400 message",
    async () => {
      const configHome = await makeIsolatedConfigHome();
      const result = await runCli({
        args: ["git", "has-remote-changes", "--json"],
        configHome,
        env: authEnv(),
      });
      expect(result.exitCode).toBe(1);
      expect(cliErrorCategory(result.stderr)).toBe("http");
    },
  );

  it("cancel-task surfaces the server's 400 message when there is no running task", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "cancel-task", "--json"],
      configHome,
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("http");
  });

  it("stash surfaces the server's 400 message when the sync type is not read-write", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "stash", "--new-branch", "wip", "--message", "x", "--no-wait", "--json"],
      configHome,
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("http");
  });

  it("branches surfaces an HttpError when no source URL is configured", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "branches", "--json"],
      configHome,
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("http");
  });

  it("add-collection surfaces the server's read-only 400 message in the default config", async () => {
    const configHome = await makeIsolatedConfigHome();
    const result = await runCli({
      args: ["git", "add-collection", "1", "--json"],
      configHome,
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("http");
  });
});
