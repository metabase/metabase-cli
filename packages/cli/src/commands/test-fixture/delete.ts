import { interruptSignal } from "../../runtime/interrupt";
import { confirmAndDelete, DeleteResult } from "../delete-runtime";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "delete", description: "Delete a test fixture by id" },
  details:
    "The server refuses to delete a fixture while any saved test has an input that names it, with a 400 that names the tests you can read and counts the others: change those inputs, or delete the tests, first. On an instance where remote sync keeps synced content read-only, the server refuses every fixture write with a 403.",
  requires: ["testFixture.delete"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    yes: { type: "boolean", description: "Skip confirmation", default: false },
    id: { type: "string", description: "Test fixture id", required: true },
  },
  outputSchema: DeleteResult,
  examples: ["mb test-fixture delete --id 3 --yes", "mb test-fixture delete --id 3"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id, "--id");
    const client = await getClient();
    await confirmAndDelete({
      id,
      yes: args.yes,
      promptMessage: `Delete test fixture ${id}?`,
      successMessage: `Deleted test fixture ${id}.`,
      abortMessage: `Aborted; test fixture ${id} was not deleted.`,
      deleteResource: () => client.testFixture.delete(id, { signal: interruptSignal }),
      ctx,
    });
  },
});
