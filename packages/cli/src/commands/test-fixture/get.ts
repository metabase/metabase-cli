import { TestFixture } from "@metabase/client/domain/test-fixture";

import { renderItem } from "../../output/render";
import { testFixtureView } from "../../output/views/test-fixture";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "get", description: "Get a test fixture by id" },
  details:
    "JSON gives the fixture's `entity_id`, which a test input names as `fixture_id`, and its `columns`; `--full` adds its `rows`, in text as in JSON. Without `--full`, the text table gives the number of columns, not the columns.",
  requires: ["testFixture.get"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "string", description: "Test fixture id", required: true },
  },
  outputSchema: TestFixture,
  examples: ["mb test-fixture get --id 3", "mb test-fixture get --id 3 --full --json"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id, "--id");
    const client = await getClient();
    renderItem(await client.testFixture.get(id, { signal: interruptSignal }), testFixtureView, ctx);
  },
});
