import {
  DATA_TEST_TYPES,
  DataTestRunCompact,
  DataTestRunStatus,
} from "@metabase/client/domain/data-test";

import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { dataTestRunView } from "../../output/views/data-test-run";
import { windowServerPage } from "../../output/window";
import { parseEnumCsv } from "../../runtime/csv";
import { interruptSignal } from "../../runtime/interrupt";
import {
  connectionFlags,
  listFlag,
  listFlagsWithDefaultLimit,
  outputFlags,
  profileFlag,
} from "../flags";
import { featureMention } from "../../runtime/command-help";
import { defineMetabaseCommand } from "../runtime";
import { TEST_REF_FORM } from "./ref-forms";
import { runScope } from "./run-scope";

export const TestRunListEnvelope = listEnvelopeSchema(DataTestRunCompact);

const DEFAULT_RUN_LIMIT = 20;

export default defineMetabaseCommand({
  meta: { name: "runs", description: "List the runs of data tests, newest first" },
  details: [
    "Lists the runs of one test with --id, or of every test of one type with --type. A run's `status` is `started` while it is in flight, then `passed`, `failed`, `error` or `timeout`. The runs of a deleted test are not listed.",
    `Needs ${featureMention("dataTestRuns")}.`,
  ].join(" "),
  requires: ["dataTestRun.list"],
  args: {
    ...outputFlags,
    ...listFlagsWithDefaultLimit(DEFAULT_RUN_LIMIT),
    ...profileFlag,
    ...connectionFlags,
    id: { type: "string", description: `Only the runs of this test, as ${TEST_REF_FORM}` },
    type: {
      type: "string",
      description: `The runs of every test of this type: ${DATA_TEST_TYPES.join(", ")}`,
    },
    statuses: listFlag({
      type: "string",
      description: `Only runs in these states, comma separated: ${DataTestRunStatus.options.join(", ")}`,
    }),
    "start-time": {
      type: "string",
      description:
        "Only runs that started in this range, a Metabase date filter such as past7days~ (the last 7 days and today) or 2026-11-01~2026-11-30",
    },
    "end-time": {
      type: "string",
      description: "Only runs that ended in this range, in the form --start-time takes",
    },
  },
  outputSchema: TestRunListEnvelope,
  examples: [
    "mb test runs --id transform-test:7",
    "mb test runs --type card --json",
    "mb test runs --type transform --statuses failed,error --limit 50",
    "mb test runs --type card --start-time past7days~",
  ],
  async run({ args, ctx, getClient }) {
    const scope = runScope(args.id, args.type);
    const statuses = parseEnumCsv(args.statuses, DataTestRunStatus, "--statuses");
    const client = await getClient();
    const { data, total } = await client.dataTestRun.list(
      {
        "test-type": scope.type,
        "test-id": scope.testId,
        statuses,
        "start-time": args["start-time"],
        "end-time": args["end-time"],
        limit: ctx.range.limit,
        offset: ctx.range.offset,
      },
      { signal: interruptSignal },
    );
    renderList(windowServerPage(data, total, ctx.range), dataTestRunView, ctx);
  },
});
