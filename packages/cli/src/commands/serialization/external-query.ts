import { DatasetQuery, ExternalQuery } from "@metabase/client/domain/query";

import { renderSummary, serializeJson } from "../../output/render";
import { externalQueryView } from "../../output/views/dataset";
import { interruptSignal } from "../../runtime/interrupt";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "external-query",
    description: "Convert a query with ids to the form serialized files hold",
  },
  details:
    "Reads an MBQL query with the instance's numeric ids, as `mb query` runs it, from --body, --file or stdin, and prints its external form as JSON: a database, table or field named by its path, and a card or other entity by its entity ID. A serialized question holds that form as its `dataset_query`. Requires an admin credential.",
  skills: [{ skill: "data-app-data", purpose: "writing a data app's question files" }],
  requires: ["dataset.externalQuery"],
  inputSchema: DatasetQuery,
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...bodyInputFlags },
  outputSchema: ExternalQuery,
  examples: [
    "mb serialization external-query --file query.json",
    "cat query.json | mb serialization external-query",
  ],
  async run({ args, ctx, getClient, readBody }) {
    const query = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const converted = await client.dataset.externalQuery(query, { signal: interruptSignal });
    renderSummary(converted, externalQueryView, () => serializeJson(converted, true), ctx);
  },
});
