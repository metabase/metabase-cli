import { SyncExportResult } from "@metabase/client/domain/git-sync";
import { ConfigError } from "@metabase/client/errors";
import type { SyncExportParams } from "@metabase/client/resources/git-sync";
import { featureAvailability, type FeatureName } from "@metabase/client/version/features";

import { warn } from "../../output/notice";
import { renderSummary } from "../../output/render";
import { syncExportView } from "../../output/views/git-sync";
import type { CommonContext } from "../context";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { gitSyncWaitFlags, parseWaitFlags } from "../wait-flags";
import { mergeRefusal } from "./merge-refusal";

import { branchFlag } from "./branch-flag";
import { formatSyncTask, taskPollOptions, throwIfFailedTask } from "./sync-task";

const BRANCH_GUARD_FEATURE = "remoteSyncBranchGuard" satisfies FeatureName;
const GUARDED_SERVERS = featureAvailability(BRANCH_GUARD_FEATURE);

export default defineMetabaseCommand({
  meta: {
    name: "export",
    description: "Export Metabase changes back to the configured git remote",
  },
  details:
    "The export targets the branch git-sync tracks. On Metabase 63+ `--branch` defaults to it and must name it (the server answers 409 for any other branch); older servers export to the branch `--branch` names and switch git-sync to it, refusing with 400 when that branch's tip is not the last synced commit unless --force is given. To push to a new branch that starts at the last synced commit and track it, run `git-sync create-branch` then `export` on Metabase 58 to 65, and `git-sync stash --new-branch` instead on 66 and newer; a `--branch` missing from the remote is refused before the export with a pointer to both. When the remote has moved past the last sync, a plain export ends in a `conflict` task on 63+ and is refused with 400 on older servers. --merge (63+) folds the remote's changes in by a three-way merge (entities changed on both sides still end in `conflict`), --force overwrites them. `git-sync export-preflight` previews which applies. A task that ends in `conflict` may make the server count the remote commit it saw as synced, so a retry, --merge included, may no longer see the remote's changes. Never answer a conflict with a retry: keep the remote's side with `import --force`, Metabase's with `export --force`, or both through a reviewed PR from a new branch (`mb skills get git-sync`, \"After a conflict task\").",
  docs: `A \`--branch\` missing from the remote exits 2. The output's \`branch\` names the target, or is \`null\` when an older server exported to the branch it tracks. ${mergeRefusal("export")}`,
  requires: ["gitSync.branch", "gitSync.branches", "gitSync.export"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    branch: {
      type: "string",
      description: `Branch to export to. Defaults to the tracked branch (the \`remote-sync-branch\` setting), which it must be on ${GUARDED_SERVERS} servers; can't be blank`,
      alias: "b",
    },
    message: {
      type: "string",
      description: "Commit message",
      alias: "m",
    },
    force: {
      type: "boolean",
      description: "Force-push, overwriting the remote's changes",
      default: false,
    },
    merge: {
      type: "boolean",
      description:
        "When the remote has moved on, merge its changes in instead of ending in `conflict`. Entities changed on both sides still end in `conflict`, and nothing is written. Can't be used with `--force`",
      default: false,
    },
    ...gitSyncWaitFlags,
  },
  outputSchema: SyncExportResult,
  examples: [
    'mb git-sync export -m "update dashboards"',
    'mb git-sync export --merge -m "update dashboards"',
    "mb git-sync export --branch main --json",
    "mb git-sync export --no-wait",
  ],
  async run({ args, ctx, getClient }) {
    const wait = parseWaitFlags(args);
    if (args.merge && args.force) {
      throw new ConfigError("--merge cannot be combined with --force");
    }
    const branch = branchFlag(args.branch);
    const params: SyncExportParams = {};
    if (branch !== null) {
      params.branch = branch;
    }
    if (args.message !== undefined && args.message !== "") {
      params.message = args.message;
    }
    if (args.force) {
      params.force = true;
    }
    if (args.merge) {
      params.merge = true;
    }
    if (wait.enabled) {
      params.wait = taskPollOptions(wait.schedule);
    }

    const mb = await getClient();
    // A guarded server answers an export to a branch missing from the remote with a 409 about the
    // tracked branch having moved, which points away from the fix.
    if (branch !== null && (await mb.gitSync.branch()) !== branch) {
      const remote = await mb.gitSync.branches();
      if (!remote.data.includes(branch)) {
        throw missingBranchError(branch);
      }
    }
    const result = await mb.gitSync.export(params);

    const target = result.branch === null ? "" : ` Branch: ${result.branch}.`;
    if (!wait.enabled) {
      renderSummary(
        result,
        syncExportView,
        `Started export task #${result.task_id}.${target}`,
        ctx,
      );
    } else {
      const final = result.final ?? null;
      const text =
        final === null ? `Export task #${result.task_id} finished.` : formatSyncTask(final);
      renderSummary(result, syncExportView, `${text}${target}`, ctx);
      throwIfFailedTask(final, "export");
    }
    emitRealignHint(ctx);
  },
});

function missingBranchError(branch: string): ConfigError {
  return new ConfigError(
    `branch "${branch}" does not exist on the remote; to create it at the last synced commit, export to it and switch git-sync to it, run \`mb git-sync create-branch ${branch}\` then \`mb git-sync export\` on Metabase 58 to 65, or \`mb git-sync stash --new-branch ${branch}\` on Metabase 66 and newer`,
  );
}

function emitRealignHint(ctx: CommonContext): void {
  if (ctx.format !== "text") {
    return;
  }
  warn(
    "\nNote: if exporting to a host-bound repo, realign the host working tree with:\n" +
      "  git -C <repo-path> restore --staged --worktree .",
  );
}
