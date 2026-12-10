import { ConfigError, errorMessage, ResponseShapeError } from "@metabase/client/errors";
import { FORBIDDEN_STATUS, HttpError } from "@metabase/client/http/errors";
import type { ListResult } from "@metabase/client/list";

import { renderSaved } from "../../output/render";
import { AnyTest } from "../../core/data-test";
import { warn } from "../../output/notice";
import { anyTestView } from "../../output/views/data-test";
import { interruptSignal } from "../../runtime/interrupt";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseEntityRef } from "../test-ref";
import { testRefText } from "../../core/data-test";
import { defineMetabaseCommand } from "../runtime";
import { ENTITY_REF_FORM } from "./ref-forms";
import { refuseForeignFields, TestBody } from "./body";
import { printable } from "../../output/table";

// The id of the entity's test named `name`, or null when it has none or the check cannot run. The
// list route asks for Data Studio access, which a create does not need, and a test a newer server
// stored may not parse; either way the server, not the check, decides the create.
async function namesakeId(
  listing: Promise<ListResult<AnyTest>>,
  name: string,
): Promise<number | null> {
  try {
    const { data } = await listing;
    return data.find((test) => test.name === name)?.id ?? null;
  } catch (error) {
    const forbidden = error instanceof HttpError && error.status === FORBIDDEN_STATUS;
    if (!forbidden && !(error instanceof ResponseShapeError)) {
      throw error;
    }
    warn(
      `Could not check the entity's tests for another named "${printable(name)}", so a duplicate is not refused: ${errorMessage(error)}`,
    );
    return null;
  }
}

export default defineMetabaseCommand({
  meta: { name: "create", description: "Create a data test from JSON" },
  details:
    "The body needs a `name`, the `inputs` standing in for every table the entity reads or modifies, and the `expectations` checked against its output or, for an action, the tables it modified. `now`, an ISO-8601 date-time with an offset such as 2026-10-13T00:00:00Z, fixes the time the entity reads as the current time, except in an action test, which takes none. `now` needs Metabase 66 or newer and must lie from 1970-01-01T00:00:01Z to 2038-01-19T03:14:07Z. `now` reaches the entity's own query only; input and expectation SQL read the database's clock. The server refuses `now` on a test of an entity written in SQL, or built on a question written in SQL (`<type>-test.now-on-native-sql`). `parameters`, an action test's alone, are the values it calls its action with. The entity comes from --id, so the body names no `<type>_id`. A `name` that another test of the entity already has is refused, naming that test: update it instead, or name this one apart.",
  requires: ["dataTest.list", "dataTest.create"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    id: {
      type: "string",
      description: `The entity under test, as ${ENTITY_REF_FORM}`,
      required: true,
    },
  },
  inputSchema: TestBody,
  outputSchema: AnyTest,
  examples: [
    "mb test create --id transform:5 --file test.json",
    "cat test.json | mb test create --id card:12",
  ],
  async run({ args, ctx, getClient, readBody }) {
    const entity = parseEntityRef(args.id);
    const body = await readBody({ flag: args.body, file: args.file });
    refuseForeignFields(entity, body);
    const client = await getClient();
    // The server keeps any number of tests of one name on an entity, so a create sent twice, as a
    // retry, would save the test twice.
    const listing = client.dataTest.list(entity.type, entity.id, {}, { signal: interruptSignal });
    const namesake = await namesakeId(listing, body.name);
    if (namesake !== null) {
      const existing = testRefText({ type: entity.type, id: namesake });
      throw new ConfigError(
        `${existing} already tests ${entity.type}:${entity.id} under the name "${printable(body.name)}"; change it with \`mb test update --id ${existing}\`, or give this test another name`,
      );
    }
    const created = await client.dataTest.create(entity.type, entity.id, body, {
      signal: interruptSignal,
    });
    const ref = testRefText({ type: entity.type, id: created.id });
    renderSaved(created, anyTestView, `Created ${ref} "${printable(created.name)}".`, ctx);
  },
});
