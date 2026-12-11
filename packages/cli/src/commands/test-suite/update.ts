import { TestSuite, TestSuiteUpdateInput } from "@metabase/client/domain/test-suite";

import { renderSaved } from "../../output/render";
import { testSuiteView } from "../../output/views/test-suite";
import { interruptSignal } from "../../runtime/interrupt";
import { warn } from "../../output/notice";
import { bodyInputFlags } from "../body-flags";
import { confirmDestructive } from "../delete-runtime";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "update", description: "Update a test suite from JSON" },
  details:
    "Only the fields the body carries are patched; `members` replaces every member, in the order given, rather than merging into them. Each member is a `test_type` and exactly one of `test_id` or `test_entity_id`, naming a test the caller can read, except that a current member the caller cannot read, or whose test is missing, is kept when named by `test_type` and `test_entity_id`. `members: []` removes every member, so it asks for confirmation on a terminal; pass `--yes` to skip it, which a non-interactive run must. The body is closed at every level. On an instance where remote sync keeps synced content read-only, the server refuses every suite write with a plain 400 that carries no error code.",
  requires: ["testSuite.update"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    yes: {
      type: "boolean",
      description: "Skip the confirmation that `members: []`, which removes every member, asks for",
      default: false,
    },
    id: { type: "string", description: "Test suite id", required: true },
  },
  inputSchema: TestSuiteUpdateInput,
  outputSchema: TestSuite,
  examples: [
    "mb test-suite update --id 5 --file suite.json",
    'mb test-suite update --id 5 --body \'{"name":"renamed"}\'',
    'mb test-suite update --id 5 --body \'{"members":[{"test_type":"transform","test_entity_id":"x8Gq1V2nYk3bJ0p9aLrTe"}]}\'',
  ],
  async run({ args, ctx, getClient, readBody }) {
    const id = parseId(args.id, "--id");
    const body = await readBody({ flag: args.body, file: args.file });
    const empties = body.members?.length === 0;
    const confirmed =
      !empties ||
      (await confirmDestructive({
        yes: args.yes,
        action: `remove every member of test suite ${id}`,
        promptMessage: `Remove every member of test suite ${id}?`,
      }));
    if (!confirmed) {
      warn(`Aborted; test suite ${id} keeps its members.`);
      return;
    }
    const client = await getClient();
    const updated = await client.testSuite.update(id, body, { signal: interruptSignal });
    renderSaved(updated, testSuiteView, `Updated test suite ${updated.id}.`, ctx);
  },
});
