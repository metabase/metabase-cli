import { parseWorktree } from "../../core/config";
import { renderSummary } from "../../output/render";
import { checkedOutView, WorktreeCheckedOut } from "../../output/views/worktree";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export default defineMetabaseCommand({
  meta: {
    name: "checkout",
    description: "Choose the worktree you work in when a request names none",
  },
  details: [
    "Checks the worktree out for you on the server, as checking it out in Metabase does, so your requests that name no worktree, from the CLI and the browser alike, work in it; `main` returns you to the main app. It leaves the profile alone: `--worktree` and `MB_WORKTREE_ID` still choose for one run, and a worktree stored with `mb auth login --worktree` is sent on every request of that profile. Admins only.",
    `Needs ${featureMention("remoteSyncWorktrees")}.`,
  ].join(" "),
  requires: ["worktree.checkout"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    target: { type: "positional", description: "Worktree id, or main", required: true },
  },
  outputSchema: WorktreeCheckedOut,
  examples: ["mb worktree checkout 2", "mb worktree checkout main"],
  async run({ args, ctx, getClient }) {
    const target = parseWorktree(args.target, "worktree");
    const client = await getClient();
    await client.worktree.checkout({ worktree_id: target === "main" ? null : target });
    const summary =
      target === "main" ? "Checked out the main app." : `Checked out worktree ${target}.`;
    renderSummary({ checked_out: target }, checkedOutView, summary, ctx);
  },
});
