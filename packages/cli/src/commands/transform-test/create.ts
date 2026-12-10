import { TransformTest, TransformTestCreateInput } from "@metabase/client/domain/transform-test";

import { renderSummary } from "../../output/render";
import { transformTestView } from "../../output/views/transform-test";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export default defineMetabaseCommand({
  meta: { name: "create", description: "Create a transform test from JSON" },
  details: [
    'The JSON body needs a `transform_id`, a `name`, the `inputs` standing in for every table the transform reads, and the `expectations` checked against its output. An input names its `table` and carries either `format: "sql"` with a `sql` query or `format: "rows"` with `columns` and `rows`. An expectation is either `type: "empty"` with the `sql` that must return nothing, or `type: "equals"` with `format: "rows"` and the `columns` and `rows` the output must hold exactly.',
    `On a server with ${featureMention("transformTestEqualsSql")} an \`equals\` may carry \`format: "sql"\` and a \`sql\` instead, whose rows the output must hold exactly; an older one saves that form but reports \`error\` for it on every run.`,
    "The body is closed at every level: a test read back with `get --full` has to shed `id`, `entity_id`, `creator_id`, `created_at`, `updated_at` and `last_run` before it can be sent. `now` pins the moment the transform reads as the current time, as an ISO-8601 date-time with an offset; `null` reads the real clock.",
    `A moment needs ${featureMention("transformTestNow")}, and such a server refuses it with 501 (\`transform-test.now-on-native-sql\`) when the transform's query is native SQL or built on a question written in SQL.`,
  ].join(" "),
  docs: "Each of an input's `columns` is a `name` and a `cast_type` the warehouse can `CAST` to, and its `rows` carry exactly those columns.",
  requires: ["transformTest.create"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
  },
  inputSchema: TransformTestCreateInput,
  outputSchema: TransformTest,
  examples: [
    "cat transform-test.json | mb transform-test create",
    "mb transform-test create --file transform-test.json",
  ],
  async run({ args, ctx, getClient, readBody }) {
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const created = await client.transformTest.create(body);
    renderSummary(
      created,
      transformTestView,
      `Created transform test ${created.id} "${created.name}".`,
      ctx,
    );
  },
});
