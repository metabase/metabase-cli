#!/usr/bin/env node
// A stand-in for `mb` that gate.test.mjs runs. It appends its argv to the file STUB_LOG names and
// answers from the scenario file STUB_SCENARIO names, keyed `data-app get`, `test coverage`,
// `transform list`, `eid`, `serialization test`, `serialization test --list` or `run:<test-ref>`. An
// answer writes `stdout`, then `stderr`, each a string or a value printed as one JSON line, then
// exits with `exit` (default 0) or kills itself with `signal`. Like the real `mb`, it refuses a
// flag its command does not take: exit 2, a `usage.unknown-flag` envelope on stderr.
import { appendFileSync, readFileSync, writeSync } from "node:fs";

const TAKES_VALUE = true;
const SWITCH = false;
const OUTPUT_FLAGS = {
  "--format": TAKES_VALUE,
  "--json": SWITCH,
  "--full": SWITCH,
  "--fields": TAKES_VALUE,
  "--max-bytes": TAKES_VALUE,
};
const CONNECTION_FLAGS = {
  "--profile": TAKES_VALUE,
  "-p": TAKES_VALUE,
  "--url": TAKES_VALUE,
  "--api-key": TAKES_VALUE,
  "--worktree": TAKES_VALUE,
  "--skip-preflight": SWITCH,
};
const LIST_FLAGS = { "--limit": TAKES_VALUE, "--offset": TAKES_VALUE };
const FLAGS = {
  "test coverage": {
    ...OUTPUT_FLAGS,
    ...LIST_FLAGS,
    ...CONNECTION_FLAGS,
    "--id": TAKES_VALUE,
  },
  "data-app get": { ...OUTPUT_FLAGS, ...CONNECTION_FLAGS },
  "transform list": { ...OUTPUT_FLAGS, ...LIST_FLAGS, ...CONNECTION_FLAGS },
  "test run": {
    ...OUTPUT_FLAGS,
    ...CONNECTION_FLAGS,
    "--timeout": TAKES_VALUE,
    "--id": TAKES_VALUE,
  },
  eid: { ...OUTPUT_FLAGS, ...CONNECTION_FLAGS, "--body": TAKES_VALUE },
  "serialization test": {
    ...OUTPUT_FLAGS,
    ...CONNECTION_FLAGS,
    "--folder": TAKES_VALUE,
    "--file": TAKES_VALUE,
    "--test": TAKES_VALUE,
    "--base": TAKES_VALUE,
    "--dirty": SWITCH,
    "--list": SWITCH,
  },
};
const EXIT_CONFIG = 2;
const EXIT_NO_ANSWER = 99;

const argv = process.argv.slice(2);
appendFileSync(process.env.STUB_LOG, `${JSON.stringify(argv)}\n`);
// `mb eid` is the one command of a single word.
const command = argv[0] === "eid" ? "eid" : argv.slice(0, 2).join(" ");
const flags = FLAGS[command];
if (flags === undefined) {
  fail(EXIT_NO_ANSWER, "internal", "internal", `stub knows no command ${command}`);
}

const values = new Map();
// `mb data-app get` takes the slug as its one positional argument.
const rest = argv.slice(command === "data-app get" ? 3 : command.split(" ").length);
for (let i = 0; i < rest.length; i++) {
  const equals = rest[i].indexOf("=");
  const name = equals === -1 ? rest[i] : rest[i].slice(0, equals);
  if (!(name in flags)) {
    fail(EXIT_CONFIG, "config", "usage.unknown-flag", `unknown flag: ${name}`);
  }
  if (flags[name] === TAKES_VALUE) {
    values.set(name, equals === -1 ? rest[++i] : rest[i].slice(equals + 1));
  } else {
    values.set(name, true);
  }
}

const listing = command === "serialization test" && values.has("--list");
const key =
  command === "test run" ? `run:${values.get("--id")}` : listing ? `${command} --list` : command;
const answer = JSON.parse(readFileSync(process.env.STUB_SCENARIO, "utf8"))[key];
if (answer === undefined) {
  fail(EXIT_NO_ANSWER, "internal", "internal", `stub has no answer for ${key}`);
}
write(1, answer.stdout);
write(2, answer.stderr);
if (answer.signal !== undefined) {
  process.kill(process.pid, answer.signal);
}
process.exit(answer.exit ?? 0);

function write(fd, value) {
  if (value !== undefined) {
    writeSync(fd, typeof value === "string" ? value : `${JSON.stringify(value)}\n`);
  }
}

function fail(exitCode, category, code, message) {
  write(2, { ok: false, error: { category, code, message, remedies: [], exitCode } });
  process.exit(exitCode);
}
