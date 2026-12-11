import { Worktree } from "@metabase/client/domain/worktree";

import { renderItem } from "../../output/render";
import { worktreeView } from "../../output/views/worktree";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export default defineMetabaseCommand({
  meta: { name: "get", description: "Get a remote-sync worktree by id" },
  details: [
    "Shows the worktree's branch, its creator and the users who checked it out. Admins only. The main app's own row is a worktree too, with `is_default` true.",
    `Needs ${featureMention("remoteSyncWorktrees")}.`,
  ].join(" "),
  requires: ["worktree.get"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "positional", description: "Worktree id", required: true },
  },
  outputSchema: Worktree,
  examples: ["mb worktree get 2", "mb worktree get 2 --json"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    const worktree = await client.worktree.get(id);
    renderItem(worktree, worktreeView, ctx);
  },
});
