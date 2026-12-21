import { TestFixtureCompact } from "@metabase/client/domain/test-fixture";

import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { testFixtureView } from "../../output/views/test-fixture";
import { windowList } from "../../output/window";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export const TestFixtureListEnvelope = listEnvelopeSchema(TestFixtureCompact);

export default defineMetabaseCommand({
  meta: { name: "list", description: "List test fixtures" },
  details:
    "Fixtures are listed in name order. JSON gives each fixture's `entity_id`, which a test input names as `fixture_id`, and its `columns`; `--full` adds the `rows`.",
  requires: ["testFixture.list"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
  },
  outputSchema: TestFixtureListEnvelope,
  examples: ["mb test-fixture list", "mb test-fixture list --json"],
  async run({ ctx, getClient }) {
    const client = await getClient();
    const { data } = await client.testFixture.list({ signal: interruptSignal });
    renderList(windowList(data, ctx.range), testFixtureView, ctx);
  },
});
