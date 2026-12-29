import { confirmAndDelete, DeleteResult } from "../delete-runtime";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "delete", description: "Permanently delete a timeline event by id" },
  details: "You can't undo this. To keep the event restorable, use `mb timeline-event archive`.",
  requires: ["timelineEvent.delete"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    yes: { type: "boolean", description: "Skip confirmation", default: false },
    id: { type: "positional", description: "Timeline event id", required: true },
  },
  outputSchema: DeleteResult,
  examples: ["mb timeline-event delete 1 --yes", "mb timeline-event delete 1"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    await confirmAndDelete({
      id,
      yes: args.yes,
      promptMessage: `Delete timeline event ${id}?`,
      successMessage: `Deleted timeline event ${id}.`,
      abortMessage: `Aborted; timeline event ${id} was not deleted.`,
      deleteResource: () => client.timelineEvent.delete(id),
      ctx,
    });
  },
});
