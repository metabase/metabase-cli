import { DataTestAdhocRun } from "@metabase/client/domain/data-test";
import type { SerializationEntityFilePatterns } from "@metabase/client/domain/serialization";

import { affectedTests, pickedTests, type SerializedTest } from "../../core/test-selection";
import { renderVerdict, type VerdictFailure } from "../../output/render";
import { adhocRunHeadline, adhocRunSummary, maskedAdhocRun } from "../../output/test-run";
import { adhocRunView } from "../../output/views/data-test";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { featureMention } from "../../runtime/command-help";
import type { EntityFile } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag, repeatableFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import {
  archiveEntityFiles,
  ENTITY_FILE_SELECTION,
  entityFileFlags,
  entityFileSelection,
} from "./entity-file-flags";
import {
  changedFiles,
  checkedTests,
  refuseSkippedTests,
  refuseUnsentChanges,
  testRefsFromRoot,
} from "./test-picks";

const DIRTY_REF = "HEAD";

interface ChangeScope {
  ref: string;
  flag: string;
}

// The entity ids of the tests to run, or null to run every test in the files.
async function testsToRun(
  named: readonly string[],
  since: ChangeScope | null,
  tests: readonly SerializedTest[],
  files: readonly EntityFile[],
  patterns: SerializationEntityFilePatterns,
): Promise<string[] | null> {
  if (named.length > 0) {
    return pickedTests(testRefsFromRoot(named), tests);
  }
  if (since === null) {
    return null;
  }
  const changes = await changedFiles(since.ref, since.flag, interruptSignal);
  const affected = affectedTests(tests, changes);
  await refuseUnsentChanges(
    tests.filter((test) => affected.includes(test.entityId)),
    changes,
    files,
    patterns,
  );
  return affected;
}

export default defineMetabaseCommand({
  meta: {
    name: "test",
    description: "Run the data tests in serialized YAML files, saving nothing",
  },
  details: [
    `${ENTITY_FILE_SELECTION} Metabase runs each transform, card, segment and measure test in the files against its entity from the files, else against the instance's entity with the same entity id. It reads fixtures the same way. It saves nothing: no test, no entity and no run. An action test is \`refused\` (\`unsupported-test-type\`), so it fails the run, and so is a card, segment or measure test on a server that runs only transform tests from files. A test file in a \`--folder\` that isn't an entity file, such as one beside a data app's source or one whose name ends in \`.yml\`, is refused, since Metabase would skip it: write each test where an export writes it, in the folder beside its entity's file that has the file's name, such as \`orders/\` for \`orders.yaml\`, in a file whose name ends in \`.yaml\`. A test in a dotfile, such as \`.kept.yaml\`, or, unless it's an entity file, in a folder whose name starts with a dot, such as \`.scratch\`, isn't refused but left out without a message, so it doesn't run.`,
    "By default every test in the files runs. `--test` runs only the tests it names, by entity id or by file from the root of the repository. `--dirty` runs only the tests the uncommitted changes affect, and `--base <ref>` those the changes since that commit affect, uncommitted ones included. A change affects a test whose own file changed, a test whose entity under test changed, and a test that reads a fixture that changed. The same files are sent however many tests run, so each test reads its entities and fixtures from them. A test picked alone can end in `error` where the run of every test passes: Metabase builds the columns of a table that a transform in the files writes from the inputs of the tests picked, and an `sql` input declares none. They refuse a changed file that a picked test reads and the files sent don't hold, since the test would read the instance's version, or the file sent with the same entity id, unless the changed file is gone, holds another entity id, or is in a folder whose name starts with a dot and isn't an entity file, and a changed file that held a test and holds none. `--dirty` and `--base` read git and need mb to run from the root of the repository.",
    "The report lists each test with its `file`, its `status` (`passed`, `failed`, `refused`, `error`, or `missing` when neither the files nor the instance hold its entity), `subject.from` (`archive`, `instance`, or null when the test never reached its entity), and its `result` or `error`. Exits 1 unless every test passed, and when the files hold no test. A passed run whose output is over `--max-bytes` exits 2 and prints no result: pass `--max-bytes 0`, as some 60 tests outgrow the default. When a change affects no test, no file is sent and the command exits 0 with an empty report, even on a server that can't run test files or measure health, and `--health` measures nothing. It still reads the entity-file patterns first, so a server that doesn't report them is refused. A file that this command can't read as YAML, and two test files with one entity id, are refused before the upload, naming the files. This command reads YAML more strictly than Metabase: it refuses a file with a repeated key, or with the character U+0085, U+2028 or U+2029, and Metabase accepts some of those files. A test that runs, or a transform or fixture it reads, that doesn't match its model's schema fails the whole run, and a card, segment or measure that doesn't match ends its own tests in `error`, and a test of another entity that uses it doesn't pass either. Other files aren't checked, so run `mb serialization lint` on the same files first. Requires an admin credential.",
    "`--health` also has Metabase plant one bug at a time in each tested transform's query, never saved, and run that transform's tests against each. The report's `health` lists each transform the tests ran against, and no card, segment or measure: `measured`, with its counts, its `catch_rate` and each mutant in `results` with its `id`, `operator`, `diff` and `verdict`: `killed` with the tests that caught it in `caught_by`, `survived`, or `invalid` with the run's `error`; or `not_measured`, with the `reason`, such as a test that didn't pass or a query that isn't native SQL. Text prints each survived mutant's diff. Health is a report and fails no test, but its output counts toward `--max-bytes`. It needs " +
      featureMention("dataTestHealth") +
      ": without it, `--health` is refused before the files are sent, unless a change affects no test.",
  ].join("\n\n"),
  requires: ["serialization.entityFilePatterns", "dataTest.runAdhoc"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...entityFileFlags,
    test: repeatableFlag({
      type: "string",
      description: "Test to run, by entity id or by file from the root of the repository",
    }),
    dirty: { type: "boolean", description: "Run only the tests the uncommitted changes affect" },
    base: {
      type: "string",
      description: "Run only the tests the changes since this commit affect",
    },
    health: {
      type: "boolean",
      description:
        "Also plant bugs in each tested transform's query and report which the tests catch",
    },
  },
  outputSchema: DataTestAdhocRun,
  examples: [
    "mb serialization test --folder .",
    "mb serialization test --folder . --dirty",
    "mb serialization test --folder . --base origin/main --json",
    "mb serialization test --folder collections --test collections/main/transforms/orders/kept.yaml",
    "mb serialization test --folder . --health",
  ],
  async run({ args, ctx, getClient, repeatedValues }) {
    const selection = entityFileSelection(repeatedValues("folder"), repeatedValues("file"));
    const named = repeatedValues("test");
    if (args.dirty === true && args.base !== undefined) {
      throw new CodedConfigError("usage.conflicting-flags", "pass --dirty or --base, not both");
    }
    const dirty: ChangeScope = { ref: DIRTY_REF, flag: "--dirty" };
    const based = args.base === undefined ? null : { ref: args.base, flag: "--base" };
    const since = args.dirty === true ? dirty : based;
    if (named.length > 0 && since !== null) {
      throw new CodedConfigError(
        "usage.conflicting-flags",
        "pass --test, or --dirty or --base, not both",
      );
    }
    const client = await getClient();
    const patterns = await client.serialization.entityFilePatterns({ signal: interruptSignal });
    const archived = await archiveEntityFiles(selection, patterns);
    const { files, archive } = archived;
    await refuseSkippedTests(selection.folders, files);
    const picked = await testsToRun(named, since, checkedTests(files), files, archived.patterns);
    // Only a change can affect no test; a request with no pick would run them all.
    if (since !== null && picked?.length === 0) {
      const none: DataTestAdhocRun = { status: "passed", results: [] };
      const unchanged = `No test, entity under test or fixture among the entity files sent changed since ${since.ref}.`;
      const summaryText =
        args.health === true ? `${unchanged}\nNo test ran, so no health was measured.` : unchanged;
      renderVerdict({ item: none, view: adhocRunView, summaryText, failure: null }, ctx);
      return;
    }
    const health = args.health === true;
    const params = picked === null ? { health } : { tests: picked, health };
    const run = maskedAdhocRun(
      await client.dataTest.runAdhoc(archive, params, { signal: interruptSignal }),
    );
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
