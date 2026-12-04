import { Library } from "@metabase/client/domain/library";
import { libraryView } from "../../output/views/library";
import { renderItem } from "../../output/render";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "get",
    description: "Show the Library and the ids of its collections (Data, Metrics, …)",
  },
  details:
    "Reads the Library root and its child collections. Use the `library-data` child's id as the target for publishing tables (or just run `mb library publish`, which resolves it for you).",
  docs: "Fails when the Library hasn't been created yet.",
  requires: ["library.get"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
  },
  outputSchema: Library,
  examples: ["mb library get", "mb library get --json"],
  async run({ ctx, getClient }) {
    const client = await getClient();
    const library = await client.library.get();
    if (library === null) {
      throw new Error(
        "The Library has not been created yet — run `mb library create` (or publish a table with `mb library publish`).",
      );
    }
    renderItem(library, libraryView, ctx);
  },
});
