import { TestFixture, TestFixtureCreateInput } from "@metabase/client/domain/test-fixture";

import { renderSaved } from "../../output/render";
import { printable } from "../../output/table";
import { testFixtureView } from "../../output/views/test-fixture";
import { interruptSignal } from "../../runtime/interrupt";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "create", description: "Create a test fixture from JSON" },
  details:
    "The JSON body needs a unique `name`, the `columns` (each a `name` and the `cast_type` its cells are cast to) and the `rows`, each an object keyed by exactly the declared column names: the server refuses a row with a missing or extra key. `format` is optional and only `rows`. The body is closed at every level. The fixture's `entity_id` is what a test input names as `fixture_id`. A `cast_type` is a `CAST` target of the database the test runs on, as in a `rows` input. The server refuses every fixture call with a 403 when the caller has no Data Studio access, and every fixture write when remote sync keeps synced content read-only.",
  requires: ["testFixture.create"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
  },
  inputSchema: TestFixtureCreateInput,
  outputSchema: TestFixture,
  examples: [
    "mb test-fixture create --file fixture.json",
    'mb test-fixture create --body \'{"name":"two orders","columns":[{"name":"id","cast_type":"INTEGER"}],"rows":[{"id":1},{"id":2}]}\'',
  ],
  async run({ args, ctx, getClient, readBody }) {
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const created = await client.testFixture.create(body, { signal: interruptSignal });
    renderSaved(
      created,
      testFixtureView,
      `Created test fixture ${created.id} "${printable(created.name)}" (entity id ${printable(created.entity_id)}).`,
      ctx,
    );
  },
});
