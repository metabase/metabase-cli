import { randomUUID } from "node:crypto";

import { FailedResultError } from "@metabase/client/errors";

import { CiEvent } from "../../core/ci-events";
import { DEFAULT_MAX_ROWS, ciEventLines } from "../../output/ci-run";
import { jsonLineWriter, lineWriter } from "../../output/render";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, formatFlags, profileFlag } from "../flags";
import { parseInteger } from "../parse-integer";
import { defineMetabaseCommand } from "../runtime";
import { runJob } from "./job";
import { lintPort, lintStage } from "./lint-stage";
import { clientPort, unitStage } from "./unit-stage";

export default defineMetabaseCommand({
  meta: {
    name: "run",
    description:
      "Lint the Metabase instance and test the transforms a branch changed, reporting each check as it finishes",
  },
  details: [
    "Finds the transforms whose files or tests changed between `--head` and its merge base with `--base`, and lists them in `job.start.checked`. Every job runs the `lint` stage. A job whose `checked` isn't empty then runs `unit`, even when `lint` fails, so one job reports both stages. Both stages use the Metabase that `--url`, `MB_URL` or `--profile` names, in that order, and that instance must already hold the branch's content.",
    "`lint` reads the instance's lint report, which covers every card, transform and segment on the instance that isn't archived or managed by Metabase, whatever the branch changed. So an entity that's already broken fails every job. Each entity with a finding gets one `broken-refs` check: it's `failed` when a finding is an error, with `detail` `{entity, errors}`, and its warning findings are the check's `warnings`. An instance with no finding gets one passed check, `id` `instance`, whose `detail` is the report's summary and whose `ms` is how long the report took.",
    "The server answers the lint report after it runs the analysis it still owes, which can take many minutes. `lint` waits up to 30 minutes and writes nothing meanwhile. On a server without the report, `lint` is skipped and passes, with the reason in `stage.end.skipped`. `lint` ends early, `errored`, with the reason in `stage.end.stopped`: no credential (`ci.no-credential`), a credential that isn't an admin's (`ci.lint-forbidden`), a rejected credential (`ci.unauthorized`), a timeout (`ci.timeout`), an HTTP error (`ci.http-error`), no connection (`ci.network-error`), or an answer it can't read (`ci.unreadable-answer`).",
    "`unit` runs the instance's tests of each checked transform. The branch tests a transform when a TransformTest file at `--head` names it in `transform_id` and its `expectations` aren't empty. A checked transform that the branch tests but the instance has no test for is `refused` with `ci.no-tests-on-instance`. A transform that neither the branch nor the instance tests gets no check, and fails nothing.",
    "Only committed content files are read: the `.yaml` files Metabase's import reads, under a top-level serialization folder such as `transforms/` or `collections/`, dotfiles excluded. When `--head` is the checked-out commit, an `uncommitted-content` warning lists the content files with uncommitted changes.",
    "With `--format json`, the default off a terminal, each event is one JSON line: `job.start`, each stage and check, then `job.end`. When a check's test ran, its `detail` is the transform test's result, with every row the server sent. A `no-content-changes` warning says the change touched no content file; an `unread-content` warning lists the untouched content files at `--head` that the job can't read, so a test in them doesn't count as the branch testing its transform.",
    "With `--format text`, the default on a terminal, the same events print as lines.",
    "Unless `--no-run-log` is given, each run also writes its events as JSON lines to `.scratch/ci-runs/<started-at>-<job>.jsonl` under the repository root, which git ignores. A run that crashes or is interrupted keeps its log, which stops before `job.end`; an error before `job.start`, such as a `--base` git can't resolve, leaves none.",
    "Exits 0 when the job passes, and 1 after `job.end` when it doesn't: `state` is `failed` when a check failed (fix what it names), or `errored` when none failed but one couldn't judge the change (fix the test or the setup). Exits 2 on a usage or config error: a bad flag, a `--repo`, `--base` or `--head` git can't resolve or relate, or a configuration a stage can't use, such as a browser-login profile bound to another URL. A missing credential isn't one: it ends each stage.",
    "A test run that times out, loses its connection or gets an HTTP error is an `error` check with a `ci.`-prefixed `detail.error_code`, and the next test runs. A 403 on the read of a transform or the run of its test is a `refused` check instead, and an error the server gives a `transform-test.` code is judged by that code. A failure every later request would repeat ends the unit stage early (`errored` unless a check failed), with the reason in `stage.end.stopped`: no credential (`ci.no-credential`), a rejected credential, no transform testing on the server, a failed entity-id lookup, or a Metabase it can't reach to read a transform or list its tests.",
    "A crash exits 1, and an interrupt exits 130. Either way the stream stops before `job.end`, the error goes to stderr, and no `--results` file is left, not even an earlier run's. A touched content file that doesn't parse at `--head` is a crash before `job.start`, so it leaves no log. If the reader closes stdout early, the job still runs to the end, writes `--results`, and exits by its state.",
  ].join("\n\n"),
  requires: [
    "eidTranslation.translate",
    "lint.report",
    "transform.get",
    "transformTest.list",
    "transformTest.run",
  ],
  args: {
    ...formatFlags,
    ...profileFlag,
    ...connectionFlags,
    base: { type: "string", description: "Ref the branch is compared against", required: true },
    head: { type: "string", description: "Ref to check", default: "HEAD" },
    repo: { type: "string", description: "Path inside the git work tree to check", default: "." },
    results: {
      type: "string",
      description:
        "Also write every event to this file, as one JSON array, with every row the server sent",
    },
    "run-log": {
      type: "boolean",
      description: "Append every event to a log under `.scratch/ci-runs`, so a UI can show the run",
      default: true,
    },
    "max-rows": {
      type: "string",
      description:
        "Row lines each failed expectation shows under `--format text`; 0 shows only counts",
      default: String(DEFAULT_MAX_ROWS),
    },
  },
  outputSchema: CiEvent,
  examples: [
    "mb ci run --base origin/main",
    "mb ci run --base origin/main --format text --results results.json",
  ],
  async run({ args, ctx, getClient }) {
    const maxRows = parseInteger(args["max-rows"], { name: "--max-rows", min: 0 });
    const state = await runJob({
      repo: args.repo,
      base: args.base,
      head: args.head,
      // Planning needs no server, so a bad ref never asks for one.
      stages: async (plan) => {
        const lint = lintStage(async () => lintPort(await getClient()));
        if (plan.checked.length === 0) {
          return [lint];
        }
        return [
          lint,
          unitStage(plan.checked, plan.untested, async () => clientPort(await getClient())),
        ];
      },
      job: randomUUID(),
      now: () => new Date(),
      write: ctx.format === "json" ? jsonLineWriter(process.stdout) : textEventWriter(maxRows),
      resultsPath: args.results ?? null,
      runLog: args["run-log"],
      signal: interruptSignal,
    });
    if (state !== "passed") {
      throw new FailedResultError(`ci job ${state}`);
    }
  },
});

function textEventWriter(maxRows: number): (event: CiEvent) => void {
  const writeLine = lineWriter(process.stdout);
  return (event) => {
    for (const line of ciEventLines(event, maxRows)) {
      writeLine(line);
    }
  };
}
