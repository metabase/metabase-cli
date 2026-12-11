import { SyncBranchCreated } from "@metabase/client/domain/git-sync";
import { ConfigError } from "@metabase/client/errors";

import { renderSummary } from "../../output/render";
import { syncBranchCreatedView } from "../../output/views/git-sync";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export default defineMetabaseCommand({
  meta: {
    name: "create-branch",
    description: "Create a new branch on the git remote, without exporting to it",
  },
  details: [
    `A server with ${featureMention("remoteSyncCreateBranchSwitchesBranch")} starts the branch at the last synced commit (the tracked branch's tip when nothing has synced yet) and switches git-sync to it,`,
    "so `create-branch` then `git-sync export` moves unpushed work onto a new branch there; `git-sync stash --new-branch` would start it at the tracked branch's tip, and its export is refused, or ends in `conflict`, once the remote has moved past the last sync. A newer server starts it at the tip of the branch the main app tracks and keeps tracking that branch; there `git-sync stash --new-branch` moves the work, starting the branch at the last synced commit. `tracked` in the result says whether git-sync switched.",
  ].join(" "),
  docs: "Creating the branch exports nothing.",
  requires: ["gitSync.createBranch"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    name: { type: "positional", description: "Branch name", required: true },
  },
  outputSchema: SyncBranchCreated,
  examples: [
    "mb git-sync create-branch feat/dashboards",
    "mb git-sync create-branch feat/x --json",
  ],
  async run({ args, ctx, getClient }) {
    const name = args.name.trim();
    if (name === "") {
      throw new ConfigError("invalid name: branch name must not be blank");
    }
    const mb = await getClient();
    const result = await mb.gitSync.createBranch({ name });
    renderSummary(result, syncBranchCreatedView, createdSummary(result), ctx);
  },
});

function createdSummary(result: SyncBranchCreated): string {
  if (result.tracked) {
    return `Created branch "${result.branch}" and switched git-sync to it.`;
  }
  return `Created branch "${result.branch}"; git-sync still tracks the branch it tracked before.`;
}
