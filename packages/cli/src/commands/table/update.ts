import {
  DATA_LAYER_MEDALLION_GATE,
  Table,
  TableUpdateInput,
  VISIBILITY_TYPE_GATE,
} from "@metabase/client/domain/table";
import { featureMention } from "../../runtime/command-help";
import { tableView } from "../../output/views/table";
import { renderSaved } from "../../output/render";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "update",
    description: "Update a table (display name, description, data layer, etc.)",
  },
  details: [
    `Changes only the fields you send, all of them the table's own metadata: \`mb field update\` edits a column's, and nothing here changes the physical columns. \`display_name\`, \`entity_type\`, \`show_in_getting_started\`, \`field_order\` and \`collection_id\` don't take \`null\`: the server would keep the old value without a word, so the body check refuses it (exit 1). It refuses \`data_authority: null\` too, which no server takes. Refused before the request (exit 2): \`visibility_type\` on a server without ${featureMention(VISIBILITY_TYPE_GATE.feature)}, and a medallion \`data_layer\` (\`gold\`, \`silver\`, \`bronze\`, \`copper\`) on a server with ${featureMention(DATA_LAYER_MEDALLION_GATE.feature)}.`,
    "Some patch releases ignore `collection_id`, so the command checks the table the server returns. If the table didn't move, the rest of the update still applies, and the command reports a `partial-write` error (exit 1) that names the collection the table stayed in.",
  ].join("\n\n"),
  requires: ["table.update"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    id: { type: "positional", description: "Table id", required: true },
  },
  inputSchema: TableUpdateInput,
  outputSchema: Table,
  examples: [
    'mb table update 42 --body \'{"display_name":"Customers"}\'',
    "mb table update 42 --file patch.json",
    "cat patch.json | mb table update 42",
  ],
  async run({ args, ctx, getClient, readBody }) {
    const id = parseId(args.id);
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const updated = await client.table.update(id, body);
    renderSaved(updated, tableView, `Updated table ${updated.id} "${updated.display_name}".`, ctx);
  },
});
