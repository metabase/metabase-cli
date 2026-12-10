import { Document, DocumentUpdateInput } from "@metabase/client/domain/document";
import { documentView } from "../../output/views/document";
import { renderSummary } from "../../output/render";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

import { NODE_ID_RULE } from "./create";

export default defineMetabaseCommand({
  meta: { name: "update", description: "Update a document by id" },
  details: NODE_ID_RULE,
  docs: "The body takes any of the `create` keys, plus `archived`, and changes only the keys you send. A `document` key replaces the whole body.",
  requires: ["document.update"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    id: { type: "positional", description: "Document id", required: true },
  },
  inputSchema: DocumentUpdateInput,
  outputSchema: Document,
  examples: [
    "cat patch.json | mb document update 1",
    "mb document update 1 --file patch.json",
    'mb document update 1 --body \'{"name":"Renamed"}\'',
    "mb document update 1 --body '{\"archived\":false}'",
  ],
  async run({ args, ctx, getClient, readBody }) {
    const id = parseId(args.id);
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const updated = await client.document.update(id, body);
    renderSummary(updated, documentView, `Updated document ${updated.id} "${updated.name}".`, ctx);
  },
});
