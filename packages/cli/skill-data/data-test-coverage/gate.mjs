#!/usr/bin/env node
// The data-test-coverage gate: exits 0 only when every entity behind a data app has tests that
// clear the depth floor in depth.mjs, no test has an error in lint.mjs, and every test passes when
// run now.
//
//   node gate.mjs <app-slug> [--kind <kind>[,<kind>...]] [--mb <path>] [mb flags, such as --profile <name>]
//
// It calls the mb that `--mb` names, else `mb` on PATH, and passes it every flag it does not take
// itself.

import { spawnSync } from "node:child_process";

import { depthProblems } from "./depth.mjs";
import { lintTest } from "./lint.mjs";

const EXIT_PASS = 0;
const EXIT_FAIL = 1;
const EXIT_CANNOT_CHECK = 2;

const KINDS = ["transform", "model", "metric", "question", "segment", "measure", "action"];
// `mb test list --include-archived` refuses transform tests, and coverage lists archived entities.
const ARCHIVABLE_TYPES = new Set(["card", "segment", "measure", "action"]);
const MB_OUTPUT_LIMIT_BYTES = 256 * 1024 * 1024;
// mb error categories that say nothing about a test: the gate could not reach a verdict. A server
// refusal (`http`, such as `unsupported-transform`) stays a verdict on the test.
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

const USAGE = `usage: node gate.mjs <app-slug> [--kind <kind>[,<kind>...]] [--mb <path>] [mb flags, such as --profile <name>]
kinds: ${KINDS.join(", ")}
exit: 0 every entity deep enough, no lint error and every test green; 1 not; 2 could not check
`;

class CannotCheck extends Error {}

function parseArgs(argv) {
  const [slug, ...rest] = argv;
  if (slug === undefined || slug.startsWith("-")) {
    throw new CannotCheck(USAGE.trimEnd());
  }
  const flags = [];
  let kinds = null;
  let command = "mb";
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--mb" || arg.startsWith("--mb=")) {
      const value = arg === "--mb" ? rest[++i] : arg.slice("--mb=".length);
      if (value === undefined || value === "") {
        throw new CannotCheck("--mb takes the path of the mb to run");
      }
      command = value;
      continue;
    }
    if (arg === "--kind" || arg.startsWith("--kind=")) {
      const value = arg === "--kind" ? rest[++i] : arg.slice("--kind=".length);
      kinds = (value ?? "").split(",").filter((kind) => kind !== "");
      const unknown = kinds.filter((kind) => !KINDS.includes(kind));
      if (kinds.length === 0 || unknown.length > 0) {
        throw new CannotCheck(`--kind takes one or more of: ${KINDS.join(", ")}`);
      }
      continue;
    }
    flags.push(arg);
  }
  return { slug, kinds, cli: { command, flags } };
}

function mb(args, cli) {
  const result = spawnSync(cli.command, [...args, ...cli.flags], {
    encoding: "utf8",
    maxBuffer: MB_OUTPUT_LIMIT_BYTES,
  });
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

// mb's JSON error envelope, or, with `category: null`, the text of a failure that printed none.
function mbError(result) {
  const text = result.stderr.trim() || result.stdout.trim();
  try {
    const error = JSON.parse(text)?.error;
    if (typeof error?.message === "string") {
      return {
        category: typeof error.category === "string" ? error.category : null,
        message: error.message,
      };
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
  }
  return { category: null, message: text };
}

function mbJson(args, cli) {
  const result = mb(args, cli);
  const source = `mb ${args.join(" ")}`;
  if (result.status !== 0) {
    throw new CannotCheck(`${source} failed: ${mbError(result).message}`);
  }
  return parseJson(result.stdout, source);
}

function coverageOf(slug, cli) {
  const coverage = mbJson(["test", "coverage", slug, "--json", "--max-bytes", "0"], cli);
  const wellFormed =
    Array.isArray(coverage?.entities) &&
    coverage.entities.every((entity) => Array.isArray(entity?.tests));
  if (!wellFormed) {
    throw new CannotCheck(`mb test coverage ${slug} printed no entities with their tests`);
  }
  return coverage;
}

function testBodies(types, cli) {
  const bodies = new Map();
  for (const type of types) {
    const args = ["test", "list", "--type", type, "--full", "--json", "--max-bytes", "0"];
    if (ARCHIVABLE_TYPES.has(type)) {
      args.push("--include-archived");
    }
    const page = mbJson(args, cli);
    if (page?.has_more !== false || !Array.isArray(page.data)) {
      throw new CannotCheck(`mb ${args.join(" ")} returned a partial list`);
    }
    for (const body of page.data) {
      if (!Array.isArray(body.inputs) || !Array.isArray(body.expectations)) {
        throw new CannotCheck(`${type}-test:${body.id} has no inputs or expectations in its body`);
      }
      bodies.set(`${body.test_type}-test:${body.id}`, body);
    }
  }
  return bodies;
}

// The lint judges whether a transform's `empty` expectations read its output, which is its target
// table, and a test body names only the transform's id.
function transformTargets(cli) {
  const args = ["transform", "list", "--json", "--fields", "id,target", "--max-bytes", "0"];
  const page = mbJson(args, cli);
  if (page?.has_more !== false || !Array.isArray(page.data)) {
    throw new CannotCheck(`mb ${args.join(" ")} returned a partial list`);
  }
  const malformed = page.data.find((transform) => typeof transform?.target?.name !== "string");
  if (malformed !== undefined) {
    throw new CannotCheck(`mb ${args.join(" ")} printed a transform without its target table`);
  }
  return new Map(page.data.map((transform) => [transform.id, transform.target]));
}

// One run at a time, about a second a test on the demo stack. Run them in parallel once an app's
// tests make the gate too slow for a commit hook.
function runProblem(ref, cli) {
  const args = ["test", "run", "--id", ref, "--json", "--max-bytes", "0"];
  const result = mb(args, cli);
  const stdout = result.stdout.trim();
  if (stdout === "") {
    const error = mbError(result);
    if (error.category === null || NO_VERDICT_CATEGORIES.has(error.category)) {
      throw new CannotCheck(`mb ${args.join(" ")} failed: ${error.message}`);
    }
    return `${ref} did not run: ${error.message}`;
  }
  const run = parseJson(stdout, `mb ${args.join(" ")}`);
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

function gate(argv) {
  const { slug, kinds, cli } = parseArgs(argv);
  const coverage = coverageOf(slug, cli);
  const entities = coverage.entities.filter(
    (entity) => kinds === null || kinds.includes(entity.kind),
  );
  if (entities.length === 0) {
    const what = kinds === null ? "no entity" : `no ${kinds.join(" or ")}`;
    throw new CannotCheck(`mb test coverage lists ${what} behind ${slug}: nothing to gate`);
  }
  const bodies = testBodies([...new Set(entities.map((entity) => entity.type))], cli);
  const targets = entities.some((entity) => entity.type === "transform")
    ? transformTargets(cli)
    : new Map();

  const lines = [];
  let shallow = 0;
  let lintErrors = 0;
  let lintWarnings = 0;
  let red = 0;
  let testCount = 0;
  for (const entity of entities) {
    const entityBodies = entity.tests.map((test) => {
      const body = bodies.get(test.ref);
      if (body === undefined) {
        throw new CannotCheck(`${test.ref} is in mb test coverage but not in mb test list`);
      }
      return body;
    });
    const depth = depthProblems(entity, entityBodies);
    const target = entity.type === "transform" ? targets.get(entity.id) : null;
    if (target === undefined) {
      throw new CannotCheck(`${entity.ref} is in mb test coverage but not in mb transform list`);
    }
    const lints = entity.tests.map((test, i) =>
      lintTest(test.ref, entity, entityBodies[i], target),
    );
    const lint = {
      errors: lints.flatMap((l) => l.errors),
      warnings: lints.flatMap((l) => l.warnings),
    };
    const runs = entity.tests.map((test) => runProblem(test.ref, cli)).filter((p) => p !== null);
    testCount += entity.tests.length;
    shallow += depth.length > 0 ? 1 : 0;
    lintErrors += lint.errors.length;
    lintWarnings += lint.warnings.length;
    red += runs.length;
    const problems = [...depth, ...lint.errors, ...runs];
    const label = `${entity.ref} ${entity.name} (${entity.kind})`;
    lines.push(problems.length === 0 ? `ok   ${label}` : `FAIL ${label}: ${problems.join("; ")}`);
    lines.push(...lint.warnings.map((warning) => `warn ${label}: ${warning}`));
  }

  const scope = kinds === null ? "" : ` (${kinds.join(", ")})`;
  const verdict = shallow === 0 && lintErrors === 0 && red === 0 ? "PASS" : "FAIL";
  lines.push(
    `${verdict} ${slug}${scope}: ${shallow} of ${entities.length} entities short of the depth floor, ${lintErrors} lint errors, ${red} of ${testCount} tests not passing, ${lintWarnings} lint warnings`,
  );
  process.stdout.write(`${lines.join("\n")}\n`);
  return verdict === "PASS" ? EXIT_PASS : EXIT_FAIL;
}

try {
  process.exitCode = gate(process.argv.slice(2));
} catch (error) {
  // Anything the gate did not expect is a fault in the gate, never a verdict on the app's tests.
  const detail =
    error instanceof CannotCheck ? error.message : `unexpected error: ${error?.stack ?? error}`;
  process.stderr.write(`gate: ${detail}\n`);
  process.exitCode = EXIT_CANNOT_CHECK;
}
