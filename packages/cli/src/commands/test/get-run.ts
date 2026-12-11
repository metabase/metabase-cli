import { DataTestRunDetail, DataTestRunDetailCompact } from "@metabase/client/domain/data-test";

import { renderItem } from "../../output/render";
import { dataTestRunDetailView } from "../../output/views/data-test-run";
import { featureMention } from "../../runtime/command-help";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

const FIELDS_BESIDE_RESULT = DataTestRunDetailCompact.omit({ result: true }).keyof().options;

export const RESULT_OVERSIZE_HINT = `leave out \`result\` with --fields ${FIELDS_BESIDE_RESULT.join(",")}, or pass --max-bytes 0 to print the run whole`;

export default defineMetabaseCommand({
  meta: {
    name: "get-run",
    description: "Get a data test run by run id, with the result it stored",
  },
  details: [
    "The positional id is a RUN id (from `test runs`, or a suite run member's `data_test_run_id`), not a test. The caller needs read access to the run's test, and the run of a deleted test is not found. `result` holds what each expectation found, or the `message` and `error-code` of the refusal that ended the run. It is null when the run stored none, and for a caller who may not read it. Two kinds of caller may: an admin, and the user who started the run, as long as they may still run the test and see every row of its database. Any other caller gets `can_read_result: false` and cannot tell whether a result was stored. The server cuts each stored string to 1,000 characters. It stores a result over 1,000,000 characters of JSON without its rows, or not at all if it is still too large. By default it clears results after 30 days and later deletes old runs.",
    `Needs ${featureMention("dataTestRuns")}.`,
  ].join(" "),
  requires: ["dataTestRun.get"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "positional", description: "Run id (from `mb test runs`)", required: true },
  },
  outputSchema: DataTestRunDetail,
  examples: ["mb test get-run 31", "mb test get-run 31 --json"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id, "run id");
    const client = await getClient();
    const run = await client.dataTestRun.get(id, { signal: interruptSignal });
    renderItem(run, dataTestRunDetailView, { ...ctx, oversizeHint: RESULT_OVERSIZE_HINT });
  },
});
