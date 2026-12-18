import { SyncImportResult } from "@metabase/client/domain/git-sync";
import type { SyncImportParams } from "@metabase/client/resources/git-sync";

import { withProgress } from "../../output/progress";
import { renderSaved, renderSavedVerdict } from "../../output/render";
import { syncImportView } from "../../output/views/git-sync";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";
import { gitSyncWaitFlags, parseWaitFlags } from "../wait-flags";

import { branchFlag } from "./branch-flag";
import { mergeRefusal } from "./merge-refusal";
import { formatSyncTask, taskFailure, taskPollOptions, WAITS_FOR_TASK } from "./sync-task";

export default defineMetabaseCommand({
  meta: {
    name: "import",
    description: "Import content from the configured git remote into Metabase",
  },
  details: [
    "A plain import refuses while Metabase holds un-pushed changes; --force discards them, --merge keeps them and folds the remote's changes in by a three-way merge.",
    mergeRefusal("import"),
    `A merge ends the task in \`conflict\`, leaving local content untouched, when entities changed on both sides, and on a server with ${featureMention("remoteSyncMergeNeedsBase")} when there is no merge base: the remote history was rewritten, or the instance has never synced. A newer server merges those against an empty base, so an entity deleted on either side comes back.`,
    "A task that ends in `conflict` may make the server count the remote commit it saw as synced, so a retry, --merge included, may no longer see the remote's changes. Never answer a conflict with a retry: keep the remote's side with `import --force`, Metabase's with `export --force`, or both through a reviewed PR from a new branch (`mb skills get git-sync`, \"After a conflict task\").",
    `On a server with ${featureMention("remoteSyncImportRequiresBranchAssertion")}, an import is refused (exit 2), with or without --branch, when no branch is tracked or the caller can't read the setting.`,
    WAITS_FOR_TASK,
  ].join(" "),
  requires: ["gitSync.import"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    branch: {
      type: "string",
      description:
        "Branch to import from, which git-sync tracks once the import succeeds. Defaults to the branch git-sync tracks; can't be blank",
      alias: "b",
    },
    force: {
      type: "boolean",
      description: "Discard the changes Metabase hasn't exported. They're lost",
      default: false,
    },
    merge: {
      type: "boolean",
      description:
        "Keep the changes Metabase hasn't exported, and merge the remote's changes in. Can't be used with `--force`",
      default: false,
    },
    ...gitSyncWaitFlags,
  },
  outputSchema: SyncImportResult,
  examples: [
    "mb git-sync import",
    "mb git-sync import --branch main --json",
    "mb git-sync import --force --no-wait",
    "mb git-sync import --merge",
  ],
  async run({ args, ctx, getClient }) {
    const wait = parseWaitFlags(args);
    if (args.merge && args.force) {
      throw new CodedConfigError(
        "usage.conflicting-flags",
        "--merge cannot be combined with --force",
      );
    }
    const branch = branchFlag(args.branch);
    const params: SyncImportParams = {};
    if (branch !== null) {
      params.branch = branch;
    }
    if (args.force) {
      params.force = true;
    }
    if (args.merge) {
      params.merge = true;
    }

    const mb = await getClient();
    const result = wait.enabled
      ? await withProgress(ctx.format, "Importing from git", (report) =>
          mb.gitSync.import({ ...params, wait: taskPollOptions(wait.schedule, report) }),
        )
      : await mb.gitSync.import(params);

    if (!wait.enabled || result.task_id === null) {
      const text =
        result.task_id === null
          ? (result.message ?? "Already up to date; nothing to import.")
          : `Started import task #${result.task_id}.`;
      renderSaved(result, syncImportView, text, ctx);
      return;
    }

    const final = result.final ?? null;
    const text =
      final === null ? `Import task #${result.task_id} finished.` : formatSyncTask(final);
    renderSavedVerdict(
      {
        item: result,
        view: syncImportView,
        summaryText: text,
        failure: taskFailure(final, "import"),
      },
      ctx,
    );
  },
});
