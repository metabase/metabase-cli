import { CardDetail, CardCreateInput } from "@metabase/client/domain/card";
import { cardView } from "../../output/views/card";
import { renderSaved } from "../../output/render";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { CARD_DATASET_QUERY, skipValidateFlag } from "../validate-query";

export default defineMetabaseCommand({
  meta: {
    name: "create",
    description: "Create a card (question, model, or metric) from JSON",
  },
  details:
    "The JSON body needs `name`, `display` (the visualization — e.g. table, bar, scalar), `dataset_query` (the query powering the card: the `mbql/query` object itself, not wrapped in another), and `visualization_settings` (`{}` is fine; its keys depend on `display`, and nothing checks them before sending). When `dataset_query` is an MBQL 5 query it is checked against a bundled JSON Schema (print it with `mb schema query`) before sending — fix the reported errors, or pass --skip-validate to send anyway. Native-SQL and legacy queries are sent unchecked.",
  skills: [
    { skill: "mbql", purpose: "author an MBQL dataset_query" },
    { skill: "native-sql", purpose: "author a native SQL dataset_query with parameters" },
    { skill: "visualization", purpose: "choose display and visualization_settings" },
  ],
  requires: ["card.create"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    ...skipValidateFlag,
  },
  inputSchema: CardCreateInput,
  embeddedDocuments: [CARD_DATASET_QUERY],
  outputSchema: CardDetail,
  examples: [
    "cat card.json | mb card create",
    "mb card create --file card.json",
    'mb card create --body \'{"name":"x","display":"table","dataset_query":{...},"visualization_settings":{}}\'',
    "mb card create --file card.json --skip-validate",
  ],
  async run({ args, ctx, getClient, readBody }) {
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const created = await client.card.create(body);
    renderSaved(created, cardView, `Created card ${created.id} "${created.name}".`, ctx);
  },
});
