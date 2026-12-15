import { TestFixture, TestFixtureUpdateInput } from "@metabase/client/domain/test-fixture";

import { renderSaved } from "../../output/render";
import { testFixtureView } from "../../output/views/test-fixture";
import { interruptSignal } from "../../runtime/interrupt";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "update", description: "Update a test fixture from JSON" },
  details:
    "Only the fields the body carries are patched; `columns` and `rows` each replace the stored list. The server refuses an update that leaves a row without exactly the fixture's columns, so change both together when you rename, add or remove a column. It doesn't check the tests that use the fixture: a test that the new rows no longer fit is refused when it runs. The body is closed at every level. The server refuses every fixture call with a 403 when the caller has no Data Studio access, and every fixture write when remote sync keeps synced content read-only.",
  requires: ["testFixture.update"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    id: { type: "string", description: "Test fixture id", required: true },
  },
  inputSchema: TestFixtureUpdateInput,
  outputSchema: TestFixture,
  examples: [
    "mb test-fixture update --id 3 --file fixture.json",
    'mb test-fixture update --id 3 --body \'{"rows":[{"id":1},{"id":2},{"id":3}]}\'',
  ],
  async run({ args, ctx, getClient, readBody }) {
    const id = parseId(args.id, "--id");
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const updated = await client.testFixture.update(id, body, { signal: interruptSignal });
    renderSaved(updated, testFixtureView, `Updated test fixture ${updated.id}.`, ctx);
  },
});
