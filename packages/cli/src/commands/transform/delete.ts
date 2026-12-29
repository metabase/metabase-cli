import { confirmAndDelete, DeleteResult } from "../delete-runtime";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "delete", description: "Delete a transform by id" },
  details:
    "To fix a failing transform, use `mb transform update <id>` instead: it keeps the transform's id and `entity_id`, which deleting and creating it again doesn't. This command keeps the output table. To drop the table, run `mb transform delete-table <id>` first.",
  requires: ["transform.delete"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    yes: { type: "boolean", description: "Skip confirmation", default: false },
    id: { type: "positional", description: "Transform id", required: true },
  },
  outputSchema: DeleteResult,
  examples: ["mb transform delete 1 --yes", "mb transform delete 1"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    await confirmAndDelete({
      id,
      yes: args.yes,
      promptMessage: `Delete transform ${id}?`,
      successMessage: `Deleted transform ${id}.`,
      abortMessage: `Aborted; transform ${id} was not deleted.`,
      deleteResource: () => client.transform.delete(id),
      ctx,
    });
  },
});
