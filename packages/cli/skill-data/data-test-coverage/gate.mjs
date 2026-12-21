#!/usr/bin/env node
// The data-test-coverage gate: exits 0 only when every entity behind a data app has tests that
// clear the depth floor in depth.mjs, no test has an error in lint.mjs, and every test that runs
// passes now. With --folder, the depth floor and the lint also read the tests and transforms in the
// entity files of each --folder, and `mb serialization test` runs their transform tests in one
// request that saves nothing: only the tests the uncommitted changes affect, or every one with
// --all. A saved test of another type, and with --all one the folders lack, runs by id. USAGE below
// states its arguments. It calls the mb that `--mb` names, else `mb` on PATH, and passes it every
// flag it does not take itself.

import { spawnSync } from "node:child_process";

import { depthProblems, sortedJson } from "./depth.mjs";
import { lintTest } from "./lint.mjs";

const EXIT_PASS = 0;
const EXIT_FAIL = 1;
const EXIT_CANNOT_CHECK = 2;
// mb exits 0 on a passed run and 1 on any other result it prints.
const RUN_EXIT = { passed: 0, other: 1 };

// Every mb call prints its whole answer, which the gate reads in full.
const UNCAPPED = ["--max-bytes", "0"];
const KINDS = ["transform", "model", "metric", "question", "segment", "measure", "action"];
// Metabase runs a test from its file only for this type; any other runs only once saved.
const RUNS_FROM_FILES = "transform";
const MB_OUTPUT_LIMIT_BYTES = 256 * 1024 * 1024;
// mb error categories that say nothing about a test: the gate could not reach a verdict.
const NO_VERDICT_CATEGORIES = new Set([
  "network",
  "timeout",
  "abort",
  "config",
  "capability",
  "response-shape",
  "internal",
  "unknown",
]);
// An `http` error is the server's verdict on the test (`unsupported-transform`), except these,
// where the server, a proxy or the credential failed.
const NO_VERDICT_CODES = new Set([
  "http.server-error",
  "http.rate-limited",
  "auth.rejected",
  "auth.forbidden",
]);
// A terminal acts on a control character and a GitHub Actions runner on `##[` or a line-leading
// `::`, so text from the server is escaped as the CLI's `printable` escapes it.
const C0 = "\\u0000-\\u001f";
const DEL_C1_AND_BIDI = "\\u007f-\\u009f\\u202a-\\u202e\\u2066-\\u2069";
const CONTROL = new RegExp(`[${C0}${DEL_C1_AND_BIDI}]`, "g");
const LINE_START_COMMAND = new RegExp("^((?:[^\\S\\r\\n\\u2028\\u2029]|\\u0085)*)::", "gm");

const USAGE = `usage: node gate.mjs <app-slug> [--kind <kind>[,<kind>...]] [--folder <dir>]... [--file <path>]... [--all] [--mb <path>] [mb flags, such as --profile <name>]
kinds: ${KINDS.join(", ")}
--folder: run the transform tests in the entity files there that the uncommitted changes affect, in one request; a saved test of another type runs by id
--file: send this entity file too, such as a collection's own file beside its folder
--all: with --folder or --file, run every test there, and by id each saved test the folder lacks, as before a commit
exit: 0 every entity deep enough, no lint error and every test that ran green; 1 not; 2 could not check
`;

class CannotCheck extends Error {}
// A mistake in the gate's own arguments, printed as written.
class UsageError extends CannotCheck {}

function printable(text) {
  return text
    .replace(CONTROL, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`)
    .replaceAll("##[", "##\\u005b")
    .replace(LINE_START_COMMAND, "$1\\u003a:");
}

// `--name value` or `--name=value`: the value, and how many arguments it took.
function flagValue(rest, i, name) {
  const arg = rest[i];
  if (arg === name) {
    return { value: rest[i + 1], taken: 2 };
  }
  return arg.startsWith(`${name}=`) ? { value: arg.slice(name.length + 1), taken: 1 } : null;
}

function parseArgs(argv) {
  const [slug, ...rest] = argv;
  if (slug === undefined || slug.startsWith("-")) {
    throw new UsageError(USAGE.trimEnd());
  }
  const flags = [];
  const runFlags = [];
  let kinds = null;
  let command = "mb";
  // Each --folder and --file as mb serialization test takes them, in the order given.
  const sources = [];
  let all = false;
  for (let i = 0; i < rest.length; ) {
    const mbPath = flagValue(rest, i, "--mb");
    const kind = flagValue(rest, i, "--kind");
    const folder = flagValue(rest, i, "--folder");
    const file = flagValue(rest, i, "--file");
    // Only `mb test run` takes `--timeout`, and a slow test needs it.
    const timeout = flagValue(rest, i, "--timeout");
    if (rest[i] === "--all") {
      all = true;
    } else if (mbPath !== null) {
      if (mbPath.value === undefined || mbPath.value === "") {
        throw new UsageError("--mb takes the path of the mb to run");
      }
      command = mbPath.value;
    } else if (kind !== null) {
      const named = (kind.value ?? "").split(",").filter((name) => name !== "");
      if (named.length === 0 || named.some((name) => !KINDS.includes(name))) {
        throw new UsageError(`--kind takes one or more of: ${KINDS.join(", ")}`);
      }
      kinds = [...new Set([...(kinds ?? []), ...named])];
    } else if (folder !== null) {
      if (folder.value === undefined || folder.value === "") {
        throw new UsageError("--folder takes a folder, from the root of the repository");
      }
      sources.push("--folder", folder.value);
    } else if (file !== null) {
      if (file.value === undefined || file.value === "") {
        throw new UsageError("--file takes an entity file, from the root of the repository");
      }
      sources.push("--file", file.value);
    } else if (timeout !== null) {
      if (timeout.value === undefined || timeout.value === "") {
        throw new UsageError("--timeout takes a number of milliseconds for each test run");
      }
      runFlags.push("--timeout", timeout.value);
    } else {
      flags.push(rest[i]);
    }
    const matched = mbPath ?? kind ?? folder ?? file ?? timeout;
    i += matched === null ? 1 : matched.taken;
  }
  if (all && sources.length === 0) {
    throw new UsageError("--all runs every test in the --folder and --file files; pass one too");
  }
  return { slug, kinds, sources, all, cli: { command, flags, runFlags } };
}

function mb(args, cli) {
  const result = spawnSync(cli.command, [...args, ...cli.flags], {
    encoding: "utf8",
    maxBuffer: MB_OUTPUT_LIMIT_BYTES,
  });
  if (result.error?.code === "ENOBUFS") {
    throw new CannotCheck(`mb ${args.join(" ")} printed more than ${MB_OUTPUT_LIMIT_BYTES} bytes`);
  }
  if (result.error !== undefined) {
    throw new CannotCheck(`could not start ${cli.command}: ${result.error.message}`);
  }
  return result;
}

function parseJson(text, source) {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    throw new CannotCheck(`${source} printed no valid JSON: ${error.message}`);
  }
}

// What mb said when it failed: `{ category, code, message }` from the JSON error envelope on the
// last line of its stderr that starts with `{` (mb may print a notice line before it). Without an
// envelope, `category` and `code` are null and `message` is all mb printed.
function mbError(result) {
  const text = result.stderr.trim() || result.stdout.trim();
  const envelopeLine = text.split("\n").findLast((line) => line.startsWith("{"));
  let error = null;
  try {
    error = envelopeLine === undefined ? null : JSON.parse(envelopeLine)?.error;
  } catch (parseError) {
    if (!(parseError instanceof SyntaxError)) {
      throw parseError;
    }
  }
  if (typeof error?.message !== "string") {
    return { category: null, code: null, message: text };
  }
  const named = (field) => (typeof error[field] === "string" ? error[field] : null);
  return { category: named("category"), code: named("code"), message: error.message };
}

function isVerdict(error) {
  return (
    error.category !== null &&
    !NO_VERDICT_CATEGORIES.has(error.category) &&
    !NO_VERDICT_CODES.has(error.code)
  );
}

function mbJson(args, cli) {
  const result = mb(args, cli);
  const source = `mb ${args.join(" ")}`;
  if (result.status !== 0) {
    throw new CannotCheck(`${source} failed: ${mbError(result).message}`);
  }
  return parseJson(result.stdout, source);
}

// The rows of a list that `--max-bytes 0` printed whole, each of which `isWhole` accepts.
function wholeList(args, cli, isWhole, lacking) {
  const page = mbJson(args, cli);
  if (page?.has_more !== false || !Array.isArray(page.data)) {
    throw new CannotCheck(`mb ${args.join(" ")} returned a partial list`);
  }
  if (!page.data.every(isWhole)) {
    throw new CannotCheck(`mb ${args.join(" ")} printed ${lacking}`);
  }
  return page.data;
}

// People name an app by its slug; mb test coverage takes the app's id.
function appIdOf(slug, cli) {
  const app = mbJson(["data-app", "get", slug, "--json"], cli);
  if (!Number.isInteger(app?.id)) {
    throw new CannotCheck(`mb data-app get ${slug} printed no app id`);
  }
  return app.id;
}

function hasBody(test) {
  return Array.isArray(test?.inputs) && Array.isArray(test?.expectations);
}

// Every entity behind the app, each with its saved tests' bodies (`--full`).
function coverageOf(slug, cli) {
  const id = `data-app:${appIdOf(slug, cli)}`;
  return wholeList(
    ["test", "coverage", "--id", id, "--full", "--json", ...UNCAPPED],
    cli,
    (entity) => Array.isArray(entity?.tests) && entity.tests.every(hasBody),
    "an entity or test without its body",
  );
}

// The instance's transforms, each with its entity id and target table. The lint judges whether a
// transform's `empty` expectations read its output, which is its target table, and a test body
// names only the transform's id; a transform file names its entity id.
function transformIndex(cli) {
  return wholeList(
    ["transform", "list", "--json", "--fields", "id,entity_id,target", ...UNCAPPED],
    cli,
    (transform) => typeof transform?.target?.name === "string",
    "a transform without its target table",
  );
}

// A server without the route answers a capability error, or, where the client can't tell why, a
// missing route; one that doesn't report which files are entity files, a missing feature. Neither
// can read the folders' files, so each saved test runs by id.
const NO_FILE_RUN_CODES = new Set(["server.route-missing", "server.feature-missing"]);

function cannotRunFiles(error) {
  return error.category === "capability" || NO_FILE_RUN_CODES.has(error.code);
}

// The tests, transforms and test fixtures the entity files of `sources` hold, as the files state
// them, or, from a server that cannot run the files, `listing` null and its reason as `note`.
function folderListing(sources, cli) {
  const args = ["serialization", "test", ...sources, "--list", "--json", ...UNCAPPED];
  const source = `mb ${args.join(" ")}`;
  const result = mb(args, cli);
  if (result.status !== 0) {
    const error = mbError(result);
    if (cannotRunFiles(error)) {
      return { listing: null, note: error.message };
    }
    throw new CannotCheck(`${source} failed: ${error.message}`);
  }
  const listing = parseJson(result.stdout, source);
  const lists = [listing?.tests, listing?.transforms, listing?.fixtures];
  if (!lists.every(Array.isArray)) {
    throw new CannotCheck(`mb ${args.join(" ")} printed no tests, transforms or fixtures`);
  }
  if (!listing.tests.every(hasBody)) {
    throw new CannotCheck(`mb ${args.join(" ")} printed a test without its body`);
  }
  return { listing, note: null };
}

// The numeric id of each entity that a test file of a type other than transform tests, by the
// entity's entity id: coverage names an entity by its numeric id alone. One `mb eid` call, made
// only when the folder holds such a file; an entity the instance lacks has no id.
function subjectIds(listing, cli) {
  const byType = new Map();
  for (const test of listing.tests.filter((t) => t.test_type !== RUNS_FROM_FILES)) {
    byType.set(
      test.test_type,
      new Set([...(byType.get(test.test_type) ?? []), test.subject_entity_id]),
    );
  }
  if (byType.size === 0) {
    return new Map();
  }
  const entityIds = Object.fromEntries([...byType].map(([type, ids]) => [type, [...ids]]));
  const args = ["eid", "--body", JSON.stringify({ entity_ids: entityIds }), "--json", ...UNCAPPED];
  const translated = mbJson(args, cli);
  if (typeof translated?.entity_ids !== "object" || translated.entity_ids === null) {
    throw new CannotCheck(`mb ${args.join(" ")} printed no entity ids`);
  }
  const found = Object.entries(translated.entity_ids).filter(([, entry]) =>
    Number.isInteger(entry?.id),
  );
  return new Map(found.map(([entityId, entry]) => [entityId, entry.id]));
}

// A fixture input carries the rows of its fixture's file in the folder, so the depth floor counts
// them; an input of a fixture the folder lacks stays as it is.
function withFixtureRows(test, fixtureRows) {
  const inputs = test.inputs.map((input) => {
    const rows = input.format === "fixture" ? fixtureRows.get(input.fixture_id) : undefined;
    return rows === undefined ? input : { ...input, rows };
  });
  return { ...test, inputs };
}

// A test's body as JSON with every object's keys sorted, so a file and the saved test it states
// compare equal whatever order each lists its keys in.
function bodyJson(test) {
  return sortedJson([test.inputs, test.expectations, test.now, test.parameters]);
}

// Entity ids are unique per type only, so an entity, a test or a result is known by both.
function entityKey(type, entityId) {
  return `${type}:${entityId}`;
}

// The app's entities with the folder's files folded in. A transform file joins the entity it is,
// matched by entity id, and gives it its target; one the instance lacks, new in the change, joins
// as an entity of its own; one the instance holds but not behind the app stays out. A test file
// joins its entity's tests, in place of the saved test with its entity id, which leaves whichever
// entity of its type holds it; a test of another type than transform finds its entity through
// `ids`. A file that states the body of a saved test of the entity it names keeps that test's id,
// so a run by id, where the folder run gives no result, runs what the file states; one that changes
// the body, or moves the test to another entity, is only the file's, as a run by id would run the
// saved body against the saved entity. Every fixture input carries its fixture's rows.
function withFolderFiles(entities, listing, transforms, ids) {
  const merged = entities.map((entity) => ({ ...entity, tests: [...entity.tests] }));
  const entityIdOf = new Map(transforms.map((transform) => [transform.id, transform.entity_id]));
  const onInstance = new Set(transforms.map((transform) => transform.entity_id));
  const byEntityId = new Map(
    merged
      .filter((entity) => entity.type === "transform")
      .map((entity) => [entityIdOf.get(entity.id), entity]),
  );
  for (const file of listing.transforms) {
    const known = byEntityId.get(file.entity_id);
    if (known !== undefined) {
      known.fileTarget = file.target;
    } else if (!onInstance.has(file.entity_id)) {
      const added = { ref: file.file, type: "transform", kind: "transform", name: file.name };
      byEntityId.set(file.entity_id, { ...added, fileTarget: file.target, tests: [] });
      merged.push(byEntityId.get(file.entity_id));
    }
  }
  const entityOf = (test) => {
    if (test.test_type === RUNS_FROM_FILES) {
      return byEntityId.get(test.subject_entity_id);
    }
    const id = ids.get(test.subject_entity_id);
    return merged.find((entity) => entity.type === test.test_type && entity.id === id);
  };
  for (const test of listing.tests) {
    const body = {
      inputs: test.inputs,
      expectations: test.expectations,
      now: test.now,
      parameters: test.parameters,
    };
    // Entity ids are unique per model only, so a test's twin is among the tests of its type.
    const ofType = merged.filter((other) => other.type === test.test_type);
    const entity = entityOf(test);
    for (const holder of ofType.filter((other) => other !== entity)) {
      holder.tests = holder.tests.filter((candidate) => candidate.entity_id !== test.entity_id);
    }
    if (entity === undefined) {
      continue;
    }
    const saved = entity.tests.find((candidate) => candidate.entity_id === test.entity_id);
    const sameBody = saved !== undefined && bodyJson(saved) === bodyJson(body);
    const folded = sameBody
      ? { ...saved, ...body }
      : { ref: test.file, entity_id: test.entity_id, ...body };
    const index = entity.tests.findIndex((candidate) => candidate.entity_id === test.entity_id);
    if (index === -1) {
      entity.tests.push(folded);
    } else {
      entity.tests[index] = folded;
    }
  }
  const fixtureRows = new Map(listing.fixtures.map((fixture) => [fixture.entity_id, fixture.rows]));
  for (const entity of merged) {
    entity.tests = entity.tests.map((test) => withFixtureRows(test, fixtureRows));
  }
  return merged;
}

function runProblem(ref, cli) {
  const args = ["test", "run", "--id", ref, "--json", ...UNCAPPED, ...cli.runFlags];
  const source = `mb ${args.join(" ")}`;
  const result = mb(args, cli);
  if (result.signal !== null) {
    throw new CannotCheck(`${source} was killed by ${result.signal}`);
  }
  const stdout = result.stdout.trim();
  if (stdout === "") {
    const error = mbError(result);
    if (!isVerdict(error)) {
      throw new CannotCheck(`${source} failed: ${error.message}`);
    }
    return `${ref} did not run: ${error.message}`;
  }
  const run = parseJson(stdout, source);
  const expectedExit = run.status === "passed" ? RUN_EXIT.passed : RUN_EXIT.other;
  if (result.status !== expectedExit) {
    throw new CannotCheck(`${source} printed a ${run.status} run and exited ${result.status}`);
  }
  return resultProblem(ref, run);
}

// What is wrong with a test's run result, or null when it passed.
function resultProblem(ref, run) {
  if (run.status === "passed") {
    return null;
  }
  const expectations = Array.isArray(run.expectations) ? run.expectations : [];
  const failed = expectations
    .filter((expectation) => expectation.status !== "passed")
    .map((expectation) => `"${expectation.name}" ${expectation.status}`);
  return failed.length === 0
    ? `${ref} ${run.status}`
    : `${ref} ${run.status}: ${failed.join(", ")}`;
}

// What is wrong with one test of a folder run, or null when it passed. A test that did not run says
// why in `error`.
function folderTestProblem(label, entry) {
  if (ran(entry)) {
    return resultProblem(label, entry.result);
  }
  return `${label} ${entry.status}: ${entry.error.message ?? "no message"}`;
}

function ran(entry) {
  return entry.status === "passed" || entry.status === "failed";
}

// What a folder result lacks that its status needs, or null when it has it all. mb checks the
// server's answer, so a result that lacks something is a fault in mb, never a verdict on a test.
function malformed(entry) {
  if (
    typeof entry?.test_type !== "string" ||
    typeof entry?.entity_id !== "string" ||
    typeof entry?.status !== "string"
  ) {
    return "a result without a test type, an entity id or a status";
  }
  if (ran(entry) && typeof entry.result?.status !== "string") {
    return `a ${entry.status} result for ${entry.entity_id} without its result`;
  }
  if (!ran(entry) && (typeof entry.error !== "object" || entry.error === null)) {
    return `a ${entry.status} result for ${entry.entity_id} without its error`;
  }
  return null;
}

const UNSUPPORTED_TYPE = "-test.unsupported-test-type";

// Metabase runs no ad hoc test of a type other than transform, and refuses each with this code. The
// test hasn't run, so a saved one runs by id.
function isUnsupportedType(entry) {
  if (entry.status !== "refused") {
    return false;
  }
  const code = entry.error.error_code;
  return typeof code === "string" && code.endsWith(UNSUPPORTED_TYPE);
}

// The tests in the entity files of `sources` run in one request that saves nothing, all of them or
// only those the uncommitted changes affect: `results` maps each test's `entityKey` to its result,
// and `picked` holds the `entityKey` of each test the run took, run or not. A server that cannot run test files
// gives `results` null and its reason as `note`, and each saved test then runs by id.
function folderRun(sources, all, cli) {
  const scope = all ? [] : ["--dirty"];
  const args = ["serialization", "test", ...sources, ...scope, "--json", ...UNCAPPED];
  const source = `mb ${args.join(" ")}`;
  const result = mb(args, cli);
  if (result.signal !== null) {
    throw new CannotCheck(`${source} was killed by ${result.signal}`);
  }
  const stdout = result.stdout.trim();
  if (stdout === "") {
    const error = mbError(result);
    if (cannotRunFiles(error)) {
      return { results: null, picked: null, note: error.message };
    }
    throw new CannotCheck(`${source} failed: ${error.message}`);
  }
  const run = parseJson(stdout, source);
  if (!Array.isArray(run?.results)) {
    throw new CannotCheck(`${source} printed no results`);
  }
  const problem = run.results.map(malformed).find((p) => p !== null);
  if (problem !== undefined) {
    throw new CannotCheck(`${source} printed ${problem}`);
  }
  // mb exits 1 for a folder that holds no test, which its server passes, but 0 when a change
  // affects no test.
  const passed = run.status === "passed" && (run.results.length > 0 || !all);
  const expectedExit = passed ? RUN_EXIT.passed : RUN_EXIT.other;
  if (result.status !== expectedExit) {
    throw new CannotCheck(`${source} printed a ${run.status} run and exited ${result.status}`);
  }
  const resultKey = (entry) => entityKey(entry.test_type, entry.entity_id);
  const judged = run.results.filter((entry) => !isUnsupportedType(entry));
  return {
    results: new Map(judged.map((entry) => [resultKey(entry), entry])),
    picked: new Set(run.results.map(resultKey)),
    note: null,
  };
}

// The entities to gate, each with its tests; the `entityKey` of the tests of every entity behind
// the app, whatever `--kind` keeps; the instance's transforms; and why the files of `sources` can't
// be read, or null. Only folder files need the transform list before the kinds are known, to match
// each file to its transform.
function gatedEntities(slug, kinds, sources, cli) {
  const covered = coverageOf(slug, cli);
  const inScope = (entity) => kinds === null || kinds.includes(entity.kind);
  const { listing, note: listingNote } =
    sources.length === 0 ? { listing: null, note: null } : folderListing(sources, cli);
  const folderTransforms = listing === null ? null : transformIndex(cli);
  const behindApp =
    listing === null
      ? covered
      : withFolderFiles(covered, listing, folderTransforms, subjectIds(listing, cli));
  const appTests = new Set(
    behindApp.flatMap((entity) =>
      entity.tests.map((test) => entityKey(entity.type, test.entity_id)),
    ),
  );
  const entities = behindApp.filter(inScope);
  if (entities.length === 0) {
    const what = kinds === null ? "no entity" : `no ${kinds.join(" or ")}`;
    throw new CannotCheck(`mb test coverage lists ${what} behind ${slug}: nothing to gate`);
  }
  if (folderTransforms !== null) {
    return { entities, appTests, transforms: folderTransforms, listingNote };
  }
  const hasTransform = entities.some((entity) => entity.type === "transform");
  const transforms = hasTransform ? transformIndex(cli) : [];
  return { entities, appTests, transforms, listingNote };
}

// The lines that say how the folder run went: a fallback to each saved test, a run of only the
// tests a change affects, and the tests the gate leaves out.
function folderNotes(folder, dirty, appTests) {
  const notes =
    folder.note === null ? [] : [`note: ran each saved test instead of --folder: ${folder.note}`];
  if (dirty) {
    notes.push(
      "note: ran only the tests the uncommitted changes affect; pass --all before you commit",
    );
  }
  // A test of an entity outside the app isn't the gate's to judge, nor one of a card, segment,
  // measure or action the instance lacks, which the gate can't place in the app. A test of an
  // entity that --kind leaves out is left out without a note.
  const leftOut = [...(folder.picked ?? [])].filter((key) => !appTests.has(key)).length;
  if (leftOut > 0) {
    const tests = leftOut === 1 ? "1 test" : `${leftOut} tests`;
    notes.push(
      `note: the gate leaves out ${tests} in the folder: of entities outside the app, or of a card, segment, measure or action the instance lacks`,
    );
  }
  return notes;
}

// How many of `entity`'s tests ran, what is wrong with each that didn't pass, the refs of those
// that ran by id, and a line for each that only a file holds and Metabase runs only once saved.
// After a change, a saved test the folder run left out isn't affected, so it doesn't run.
function entityRuns(entity, folder, dirty, cli) {
  const fromFolder = (test) => folder.results?.get(entityKey(entity.type, test.entity_id));
  const toRun = entity.tests.filter(
    (test) => !dirty || folder.picked.has(entityKey(entity.type, test.entity_id)),
  );
  // A test only a file holds has no id to run by.
  const fileOnly = (test) => test.id === undefined && fromFolder(test) === undefined;
  const unrunnable = toRun.filter((test) => fileOnly(test) && entity.type !== RUNS_FROM_FILES);
  const byId = toRun.filter((test) => fromFolder(test) === undefined && test.id !== undefined);
  const runs = toRun
    .filter((test) => !unrunnable.includes(test))
    .map((test) => {
      if (fromFolder(test) !== undefined) {
        return folderTestProblem(test.ref, fromFolder(test));
      }
      return byId.includes(test)
        ? runProblem(test.ref, cli)
        : `${test.ref} did not run: only a run of the folder's files can run it`;
    })
    .filter((p) => p !== null);
  const onlyInFiles = unrunnable.map(
    (test) => `${test.ref} only in a file; Metabase can't run ${entity.type} tests from files yet`,
  );
  return {
    count: toRun.length - unrunnable.length,
    runs,
    onlyInFiles,
    byId: byId.map((test) => test.ref),
  };
}

function gate(argv) {
  const { slug, kinds, sources, all, cli } = parseArgs(argv);
  const { entities, appTests, transforms, listingNote } = gatedEntities(slug, kinds, sources, cli);
  const targets = new Map(transforms.map((transform) => [transform.id, transform.target]));

  const folder =
    sources.length === 0 || listingNote !== null
      ? { results: null, picked: null, note: listingNote }
      : folderRun(sources, all, cli);
  const dirty = folder.results !== null && !all;
  const lines = folderNotes(folder, dirty, appTests);
  let shallow = 0;
  let lintErrors = 0;
  let lintWarnings = 0;
  let red = 0;
  let testCount = 0;
  let fileOnlyCount = 0;
  for (const entity of entities) {
    const depth = depthProblems(entity, entity.tests);
    const target =
      entity.type === "transform" ? (entity.fileTarget ?? targets.get(entity.id)) : null;
    if (target === undefined) {
      throw new CannotCheck(`${entity.ref} is in mb test coverage but not in mb transform list`);
    }
    const lints = entity.tests.map((test) => lintTest(test.ref, entity, test, target));
    const lint = {
      errors: lints.flatMap((l) => l.errors),
      warnings: lints.flatMap((l) => l.warnings),
    };
    const { count, runs, onlyInFiles, byId } = entityRuns(entity, folder, dirty, cli);
    testCount += count;
    fileOnlyCount += onlyInFiles.length;
    shallow += depth.length > 0 ? 1 : 0;
    lintErrors += lint.errors.length;
    lintWarnings += lint.warnings.length;
    red += runs.length;
    const problems = [...depth, ...lint.errors, ...runs, ...onlyInFiles];
    const label = `${entity.ref} ${entity.name} (${entity.kind})`;
    lines.push(problems.length === 0 ? `ok   ${label}` : `FAIL ${label}: ${problems.join("; ")}`);
    lines.push(...lint.warnings.map((warning) => `warn ${label}: ${warning}`));
    // A run by id tests the instance's version of the entity, never the folder's file of it.
    // Where the folder run fell back to runs by id, its note says so already.
    if (folder.results !== null && byId.length > 0) {
      lines.push(
        `note ${label}: ${byId.join(", ")} ran by id, against the instance's version of it, not its file in the folder`,
      );
    }
  }

  const scope = kinds === null ? "" : ` (${kinds.join(", ")})`;
  const clean = shallow === 0 && lintErrors === 0 && red === 0 && fileOnlyCount === 0;
  const verdict = clean ? "PASS" : "FAIL";
  const fileOnly =
    fileOnlyCount === 0 ? "" : `, ${fileOnlyCount} only in files Metabase can't run yet`;
  lines.push(
    `${verdict} ${slug}${scope}: ${shallow} of ${entities.length} entities short of the depth floor, ${lintErrors} lint errors, ${red} of ${testCount} tests not passing${fileOnly}, ${lintWarnings} lint warnings`,
  );
  process.stdout.write(`${lines.map(printable).join("\n")}\n`);
  return verdict === "PASS" ? EXIT_PASS : EXIT_FAIL;
}

try {
  process.exitCode = gate(process.argv.slice(2));
} catch (error) {
  // Anything the gate did not expect is a fault in the gate, never a verdict on the app's tests.
  const detail = !(error instanceof CannotCheck)
    ? `unexpected error: ${error?.stack ?? error}`
    : error instanceof UsageError
      ? error.message
      : printable(error.message);
  process.stderr.write(`gate: ${detail}\n`);
  process.exitCode = EXIT_CANNOT_CHECK;
}
