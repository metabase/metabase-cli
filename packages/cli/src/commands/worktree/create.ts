import { Worktree } from "@metabase/client/domain/worktree";
import { ConfigError } from "@metabase/client/errors";

import { renderSummary } from "../../output/render";
import { worktreeView } from "../../output/views/worktree";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export default defineMetabaseCommand({
  meta: { name: "create", description: "Create a remote-sync worktree for a branch" },
  details: [
    "Creates a worktree that tracks a branch the repository already has; `mb git-sync create-branch` makes one. The worktree starts empty: run `mb git-sync import --worktree <id>` to pull the branch's content into it. Admins only, on a server whose remote is set up.",
    `Needs ${featureMention("remoteSyncWorktrees")}.`,
  ].join(" "),
  requires: ["worktree.create"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    branch: {
      type: "string",
      description: "Branch the worktree tracks; it must exist in the repository",
      alias: "b",
      required: true,
    },
  },
  outputSchema: Worktree,
  examples: ["mb worktree create --branch feat/dashboards", "mb worktree create -b feat/x --json"],
  async run({ args, ctx, getClient }) {
    const branch = args.branch.trim();
    if (branch === "") {
      throw new ConfigError("invalid --branch: branch name must not be blank");
    }
    const client = await getClient();
    const worktree = await client.worktree.create({ branch });
    renderSummary(
      worktree,
      worktreeView,
      `Created worktree ${worktree.id} for branch "${worktree.branch}". Run \`mb git-sync import --worktree ${worktree.id}\` to pull its content.`,
      ctx,
    );
  },
});
