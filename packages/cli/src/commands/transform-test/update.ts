import { TransformTest, TransformTestUpdateInput } from "@metabase/client/domain/transform-test";

import { renderSummary } from "../../output/render";
import { transformTestView } from "../../output/views/transform-test";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export default defineMetabaseCommand({
  meta: { name: "update", description: "Update a transform test from JSON" },
  details: [
    "Only the fields the body carries are patched. `inputs` and `expectations` replace what is stored rather than merging into it, and take the shapes `create` describes.",
    `An \`equals\` expectation in \`format: "sql"\` runs on a server with ${featureMention("transformTestEqualsSql")}, while an older one saves it but reports \`error\` for it on every run.`,
    "The body is closed at every level: a test read back with `get --full` has to shed `id`, `entity_id`, `creator_id`, `created_at`, `updated_at` and `last_run` before it can be sent. `now` pins the moment the transform reads as the current time, as an ISO-8601 date-time with an offset; `null` reads the real clock.",
    `A moment needs ${featureMention("transformTestNow")}, and such a server refuses it with 501 (\`transform-test.now-on-native-sql\`) when the transform's query is native SQL or built on a question written in SQL.`,
  ].join(" "),
  requires: ["transformTest.update"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    id: { type: "positional", description: "Transform test id", required: true },
  },
  inputSchema: TransformTestUpdateInput,
  outputSchema: TransformTest,
  examples: [
    "cat patch.json | mb transform-test update 1",
    "mb transform-test update 1 --file patch.json",
    'mb transform-test update 1 --body \'{"name":"renamed"}\'',
    "mb transform-test get 1 --full --json | jq 'del(.id, .entity_id, .creator_id, .created_at, .updated_at, .last_run)' | mb transform-test update 1 --file -",
  ],
  async run({ args, ctx, getClient, readBody }) {
    const id = parseId(args.id);
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const updated = await client.transformTest.update(id, body);
    renderSummary(updated, transformTestView, `Updated transform test ${updated.id}.`, ctx);
  },
});
