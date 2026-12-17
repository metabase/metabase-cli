import { z } from "zod";

import { DataTestAdhocRun, DataTestRunResult } from "@metabase/client/domain/data-test";

import { renderVerdict, type VerdictFailure } from "../../output/render";
import { adhocRunHeadline, adhocRunSummary, testRunSummary } from "../../output/test-run";
import { adhocRunView, testRunResultView } from "../../output/views/data-test";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { featureMention } from "../../runtime/command-help";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag, requestTimeoutFlag } from "../flags";
import { parseId } from "../parse-id";
import { parseTestRef } from "../test-ref";
import { testRefText } from "../../core/data-test";
import { defineMetabaseCommand } from "../runtime";
import {
  archiveEntityFiles,
  ENTITY_FILE_SELECTION,
  entityFileFlags,
  entityFileSelection,
} from "../serialization/entity-file-flags";
import { TEST_REF_FORM } from "./ref-forms";

export default defineMetabaseCommand({
  meta: { name: "run", description: "Run a saved data test, or the tests in entity files" },
  details: [
    'Pass `--id` to run one saved test, or `--folder` and `--file` to run every test in those entity files, never both. Either run is one synchronous request, so --timeout bounds the whole of it. The result goes to stdout. A run that doesn\'t pass exits 1 and also writes an error to stderr, a `{"ok":false,...}` envelope in JSON output.',
    `\`--folder\` and \`--file\` need ${featureMention("dataTestAdhoc")} and an admin credential, and save nothing: Metabase runs each transform test in the files against its transform from the files, else the instance's transform with the same entity id, and records no run. ${ENTITY_FILE_SELECTION} The report lists each test with its \`file\`, its \`status\` (\`passed\`, \`failed\`, \`refused\`, \`error\`, or \`missing\` when neither the files nor the instance hold its transform), \`subject.from\` (\`archive\` or \`instance\`), and its \`result\` or \`error\`. Files that hold no test also exit 1. An entity file that doesn't read or doesn't match its model's schema fails the whole run, so run \`mb serialization lint\` on the same files first.`,
  ].join("\n\n"),
  requires: ["dataTest.run", "serialization.entityFilePatterns", "dataTest.runAdhoc"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...requestTimeoutFlag,
    id: {
      type: "string",
      description: `The test, as ${TEST_REF_FORM}; not a positional argument`,
    },
    ...entityFileFlags,
  },
  outputSchema: z.union([DataTestRunResult, DataTestAdhocRun]),
  examples: [
    "mb test run --id transform-test:7",
    "mb test run --id card-test:34 --json",
    "mb test run --id card-test:34 --timeout 300000",
    "mb test run --folder collections --folder databases",
  ],
  async run({ args, ctx, getClient, repeatedValues }) {
    const folders = repeatedValues("folder");
    const files = repeatedValues("file");
    const sendsFiles = folders.length > 0 || files.length > 0;
    const options = { timeoutMs: parseId(args.timeout, "timeout"), signal: interruptSignal };
    if (args.id !== undefined && sendsFiles) {
      throw new CodedConfigError(
        "usage.conflicting-flags",
        "pass --id for a saved test, or --folder and --file for the tests in entity files, not both",
      );
    }
    if (args.id !== undefined) {
      const ref = parseTestRef(args.id);
      const text = testRefText(ref);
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
      return;
    }
    if (!sendsFiles) {
      throw new CodedConfigError(
        "usage.missing-argument",
        "pass --id for a saved test, or --folder or --file for the tests in entity files",
      );
    }
    const selection = entityFileSelection(folders, files);
    const client = await getClient();
    const patterns = await client.serialization.entityFilePatterns({ signal: interruptSignal });
    const { archive } = await archiveEntityFiles(selection, patterns);
    const run = await client.dataTest.runAdhoc(archive, options);
    const summary = adhocRunSummary(run);
    // The server passes an archive that holds no test, but nothing was checked.
    const passed = run.status === "passed" && run.results.length > 0;
    const failure: VerdictFailure = (oversize) =>
      oversize === null ? adhocRunHeadline(run) : `${summary}\nIts ${oversize}`;
    renderVerdict(
      { item: run, view: adhocRunView, summaryText: summary, failure: passed ? null : failure },
      ctx,
    );
  },
});
