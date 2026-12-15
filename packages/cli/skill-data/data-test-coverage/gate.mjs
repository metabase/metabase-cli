#!/usr/bin/env node
// The data-test-coverage gate: exits 0 only when every entity behind a data app has tests that
// clear the depth floor in depth.mjs and every one of those tests passes when run now.
//
//   node gate.mjs <app-slug> [--kind <kind>[,<kind>...]] [mb flags, such as --profile <name>]
//
// It calls `mb` on PATH and passes it every flag it does not take itself.

import { spawnSync } from "node:child_process";

import { depthProblems } from "./depth.mjs";

const EXIT_PASS = 0;
const EXIT_FAIL = 1;
const EXIT_CANNOT_CHECK = 2;

const KINDS = ["transform", "model", "metric", "question", "segment", "measure", "action"];
// `mb test list --include-archived` refuses transform tests, and coverage lists archived entities.
const ARCHIVABLE_TYPES = new Set(["card", "segment", "measure", "action"]);
const MB_OUTPUT_LIMIT_BYTES = 256 * 1024 * 1024;

const USAGE = `usage: node gate.mjs <app-slug> [--kind <kind>[,<kind>...]] [mb flags, such as --profile <name>]
kinds: ${KINDS.join(", ")}
exit: 0 every entity deep enough and every test green; 1 not; 2 could not check
`;

class CannotCheck extends Error {}

function parseArgs(argv) {
  const [slug, ...rest] = argv;
  if (slug === undefined || slug.startsWith("-")) {
    throw new CannotCheck(USAGE.trimEnd());
  }
  const mbArgs = [];
  let kinds = null;
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--kind" || arg.startsWith("--kind=")) {
      const value = arg === "--kind" ? rest[++i] : arg.slice("--kind=".length);
      kinds = (value ?? "").split(",").filter((kind) => kind !== "");
      const unknown = kinds.filter((kind) => !KINDS.includes(kind));
      if (kinds.length === 0 || unknown.length > 0) {
        throw new CannotCheck(`--kind takes one or more of: ${KINDS.join(", ")}`);
      }
      continue;
    }
    mbArgs.push(arg);
  }
  return { slug, kinds, mbArgs };
}

function mb(args, mbArgs) {
  const result = spawnSync("mb", [...args, ...mbArgs], {
    encoding: "utf8",
    maxBuffer: MB_OUTPUT_LIMIT_BYTES,
  });
  if (result.error !== undefined) {
    throw new CannotCheck(`could not start mb: ${result.error.message}`);
  }
  return result;
}

// mb's JSON error envelope carries the message; anything else is passed on as it came.
function mbErrorMessage(result) {
  const text = result.stderr.trim() || result.stdout.trim();
  try {
    const message = JSON.parse(text).error.message;
    if (typeof message === "string") {
      return message;
    }
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof TypeError)) {
      throw error;
    }
  }
  return text;
}

function mbJson(args, mbArgs) {
  const result = mb(args, mbArgs);
  if (result.status !== 0) {
    throw new CannotCheck(`mb ${args.join(" ")} failed: ${mbErrorMessage(result)}`);
  }
  return JSON.parse(result.stdout);
}

function testBodies(types, mbArgs) {
  const bodies = new Map();
  for (const type of types) {
    const args = ["test", "list", "--type", type, "--full", "--json", "--max-bytes", "0"];
    if (ARCHIVABLE_TYPES.has(type)) {
      args.push("--include-archived");
    }
    const page = mbJson(args, mbArgs);
    if (page.has_more !== false) {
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

// ponytail: one run at a time, about a second a test on the demo stack; run them in parallel once an
// app's tests make the gate too slow for a commit hook.
function runProblem(ref, mbArgs) {
  const result = mb(["test", "run", "--id", ref, "--json", "--max-bytes", "0"], mbArgs);
  const stdout = result.stdout.trim();
  if (stdout === "") {
    return `${ref} did not run: ${mbErrorMessage(result)}`;
  }
  const run = JSON.parse(stdout);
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
  const { slug, kinds, mbArgs } = parseArgs(argv);
  const coverage = mbJson(["test", "coverage", slug, "--json", "--max-bytes", "0"], mbArgs);
  const entities = coverage.entities.filter(
    (entity) => kinds === null || kinds.includes(entity.kind),
  );
  if (entities.length === 0) {
    const what = kinds === null ? "no entity" : `no ${kinds.join(" or ")}`;
    throw new CannotCheck(`mb test coverage lists ${what} behind ${slug}: nothing to gate`);
  }
  const bodies = testBodies([...new Set(entities.map((entity) => entity.type))], mbArgs);

  const lines = [];
  let shallow = 0;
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
    const runs = entity.tests.map((test) => runProblem(test.ref, mbArgs)).filter((p) => p !== null);
    testCount += entity.tests.length;
    shallow += depth.length > 0 ? 1 : 0;
    red += runs.length;
    const problems = [...depth, ...runs];
    const label = `${entity.ref} ${entity.name} (${entity.kind})`;
    lines.push(problems.length === 0 ? `ok   ${label}` : `FAIL ${label}: ${problems.join("; ")}`);
  }

  const scope = kinds === null ? "" : ` (${kinds.join(", ")})`;
  const verdict = shallow === 0 && red === 0 ? "PASS" : "FAIL";
  lines.push(
    `${verdict} ${slug}${scope}: ${shallow} of ${entities.length} entities short of the depth floor, ${red} of ${testCount} tests not passing`,
  );
  process.stdout.write(`${lines.join("\n")}\n`);
  return verdict === "PASS" ? EXIT_PASS : EXIT_FAIL;
}

try {
  process.exitCode = gate(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof CannotCheck || error instanceof SyntaxError)) {
    throw error;
  }
  process.stderr.write(`gate: ${error.message}\n`);
  process.exitCode = EXIT_CANNOT_CHECK;
}
