import { confirmAndDelete, DeleteResult } from "../delete-runtime";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export default defineMetabaseCommand({
  meta: { name: "delete", description: "Delete a remote-sync worktree by id" },
  details: [
    "Deletes the worktree with its content; changes not exported from it are lost. The users who checked it out work in the main app from then on. The main app cannot be deleted. Admins only.",
    `Needs ${featureMention("remoteSyncWorktrees")}.`,
  ].join(" "),
  requires: ["worktree.delete"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    yes: { type: "boolean", description: "Skip confirmation", default: false },
    id: { type: "positional", description: "Worktree id", required: true },
  },
  outputSchema: DeleteResult,
  examples: ["mb worktree delete 2 --yes", "mb worktree delete 2"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    await confirmAndDelete({
      id,
      yes: args.yes,
      promptMessage: `Delete worktree ${id} and its content?`,
      successMessage: `Deleted worktree ${id}.`,
      abortMessage: `Aborted; worktree ${id} was not deleted.`,
      deleteResource: () => client.worktree.delete(id),
      ctx,
    });
  },
});
