import { SyncExportPreflight } from "@metabase/client/domain/git-sync";

import { renderSummary } from "../../output/render";
import { formatExportPreflight, syncExportPreflightView } from "../../output/views/git-sync";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

import { branchFlag } from "./branch-flag";

export default defineMetabaseCommand({
  meta: {
    name: "export-preflight",
    description: "Preview what an export would do against the live remote branch, without writing",
  },
  details: [
    "Compares the current Metabase content with the remote branch. `has_changes` says whether the remote has advanced past the last synced version (on servers that count a task that ended in `conflict` as synced, false after one), `clean` whether a three-way merge would apply without conflicts, `conflicts` names the entities that would conflict, `summary` counts the remote changes a merge would fold in, `force_push_casualties` names the remote content a force push would discard, and `reason` is `history-rewritten` when the remote was force-pushed or rebased so no merge base exists.",
    `On an instance that has never synced, a server with ${featureMention("remoteSyncMergeNeedsBase")} answers \`has_changes\` false and no casualties, although a forced export then replaces the remote's managed directories wholesale, and a newer one compares against an empty base, so everything the remote holds counts as its change. With no merge base, such an older server can only force-push, while a newer one merges against an empty base, which brings back what either side deleted.`,
    "The branch must be the one git-sync tracks; the server answers 409 otherwise. Without --branch, the preflight is refused (exit 2), before it contacts the remote, when no branch is tracked or the caller can't read the setting.",
  ].join(" "),
  docs: [
    "`reason` is `null` unless the history was rewritten.",
    "When `has_changes` is `true` and `reason` is `null`: if `clean` is `true`, run `export --merge`; if it's `false`, push to a new branch as [mb git-sync export](#mb-git-sync-export) describes, and open a PR into the old branch.",
    "After a task that ended in `conflict`, don't export on this answer: the remote's changes aren't in Metabase, and an export, `--merge` included, doesn't bring them in. Keep one side, or both through a PR, as [mb git-sync import](#mb-git-sync-import) describes.",
  ].join("\n\n"),
  requires: ["gitSync.exportPreflight", "gitSync.trackedBranch"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    branch: {
      type: "string",
      description:
        "Branch to preview against. Defaults to the branch git-sync tracks, which it must be (409 otherwise); can't be blank",
      alias: "b",
    },
  },
  outputSchema: SyncExportPreflight,
  examples: ["mb git-sync export-preflight", "mb git-sync export-preflight --branch main --json"],
  async run({ args, ctx, getClient }) {
    const given = branchFlag(args.branch);
    const mb = await getClient();
    const branch = given ?? (await mb.gitSync.trackedBranch());
    const result = await mb.gitSync.exportPreflight({ branch });
    renderSummary(
      result,
      syncExportPreflightView,
      () => formatExportPreflight(branch, result),
      ctx,
    );
  },
});
