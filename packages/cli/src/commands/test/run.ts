import { DataTestRunResult } from "@metabase/client/domain/data-test";

import { renderVerdict, type VerdictFailure } from "../../output/render";
import { testRunSummary } from "../../output/test-run";
import { testRunResultView } from "../../output/views/data-test";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag, requestTimeoutFlag } from "../flags";
import { parseId } from "../parse-id";
import { parseTestRef } from "../test-ref";
import { testRefText } from "../../core/data-test";
import { defineMetabaseCommand } from "../runtime";
import { TEST_REF_FORM } from "./ref-forms";

export default defineMetabaseCommand({
  meta: { name: "run", description: "Run a data test" },
  details:
    'The run is one synchronous request, so --timeout bounds the whole of it. The result goes to stdout. A test that does not pass exits 1 and also writes an error to stderr, a `{"ok":false,...}` envelope in JSON output.',
  requires: ["dataTest.run"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...requestTimeoutFlag,
    id: {
      type: "string",
      description: `The test, as ${TEST_REF_FORM}; not a positional argument`,
      required: true,
    },
  },
  outputSchema: DataTestRunResult,
  examples: [
    "mb test run --id transform-test:7",
    "mb test run --id card-test:34 --json",
    "mb test run --id card-test:34 --timeout 300000",
  ],
  async run({ args, ctx, getClient }) {
    const ref = parseTestRef(args.id);
    const text = testRefText(ref);
    const options = { timeoutMs: parseId(args.timeout, "timeout"), signal: interruptSignal };
    const client = await getClient();
    const result = await client.dataTest.run(ref.type, ref.id, options);
    const summary = testRunSummary(text, result);
    const failure: VerdictFailure = (oversize) =>
      oversize === null ? `${text} ${result.status}` : `${summary} Its ${oversize}`;
    renderVerdict(
      {
        item: result,
        view: testRunResultView,
        summaryText: summary,
        failure: result.status === "passed" ? null : failure,
      },
      ctx,
    );
  },
});
