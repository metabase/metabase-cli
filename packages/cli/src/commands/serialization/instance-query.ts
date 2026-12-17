import { DatasetQuery, ExternalQuery } from "@metabase/client/domain/query";

import { renderSummary, serializeJson } from "../../output/render";
import { datasetQueryView } from "../../output/views/dataset";
import { interruptSignal } from "../../runtime/interrupt";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "instance-query",
    description: "Convert a query from a serialized file to one with the instance's ids",
  },
  details:
    "Reads an MBQL query in the external form a serialized file holds, as JSON, from --body, --file or stdin, and prints it as JSON with the instance's numeric ids in place of paths and entity IDs, the form `mb query` runs. A reference that doesn't resolve on the instance is refused. Requires an admin credential.",
  requires: ["dataset.instanceQuery"],
  inputSchema: ExternalQuery,
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...bodyInputFlags },
  outputSchema: DatasetQuery,
  examples: [
    "mb serialization instance-query --file external-query.json",
    "mb serialization instance-query --file external-query.json | mb query",
  ],
  async run({ args, ctx, getClient, readBody }) {
    const query = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const converted = await client.dataset.instanceQuery(query, { signal: interruptSignal });
    renderSummary(converted, datasetQueryView, () => serializeJson(converted, true), ctx);
  },
});
