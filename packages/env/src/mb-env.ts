#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";

import { errorMessage } from "@metabase/client";

import packageJson from "../package.json" with { type: "json" };

import {
  type CommandInvocation,
  commandOf,
  doctorOptions,
  type Invocation,
  parseInvocation,
  releaseToFetch,
  runOptions,
  type Subcommand,
  upOptions,
  wantsJson,
} from "./args";
import { withConfig } from "./config";
import { doctor } from "./doctor";
import { createEmitter, type Emit, ENV_EVENT_VERSION, type EnvEvent, eventText } from "./events";
import { fetchJar } from "./fetch";
import { helpCommand, helpText } from "./help";
import { cacheDir } from "./pins";
import { run } from "./run";
import { EXIT_CODES, exitCodeFor, StageError } from "./stage";
import { RELOAD, up } from "./up";

const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const RELOAD_SIGNAL = "SIGUSR1";

// Listened for before anything else runs: with no listener, Node opens its inspector on SIGUSR1,
// through which any local process could run code inside mb-env, which holds the license token and
// the database secrets. Only `up` acts on it.
const reloads = new EventTarget();
process.on(RELOAD_SIGNAL, () => reloads.dispatchEvent(new Event(RELOAD)));

// A reader that closes stderr early, as `| head` does, ends mb-env's output but not mb-env: an
// EPIPE left unhandled would crash it before its stop and logout ran.
let stderrOpen = true;
process.stderr.on("error", () => {
  stderrOpen = false;
});

// mb-env's own output goes to stderr, text or JSON, so `<command>` keeps stdout.
function writeStderr(line: string): void {
  if (stderrOpen) {
    process.stderr.write(line);
  }
}

function writeText(event: EnvEvent): void {
  const text = eventText(event);
  if (text !== null) {
    writeStderr(`mb-env: ${text}\n`);
  }
}

function writeJson(event: EnvEvent): void {
  writeStderr(`${JSON.stringify(event)}\n`);
}

// A usage error is one line, and the next names the help that explains it.
function report(error: unknown, emit: Emit, command: Subcommand | null): number {
  const stage = error instanceof StageError ? error.stage : null;
  emit({ type: "env.error", stage, message: errorMessage(error) });
  if (stage === "usage") {
    emit({ type: "env.usage", help: helpCommand(command) });
  }
  return exitCodeFor(error);
}

function emitterFor(json: boolean): Emit {
  return createEmitter({
    job: randomUUID(),
    now: () => new Date(),
    write: json ? writeJson : writeText,
  });
}

async function dispatch(
  invocation: CommandInvocation,
  signal: AbortSignal,
  emit: Emit,
): Promise<number> {
  const settings = await withConfig(invocation.config, invocation.settings);
  const env = process.env;
  const caller = {
    cwd: process.cwd(),
    env,
    platform: process.platform,
    cache: cacheDir(env, homedir(), process.platform),
    signal,
    emit,
  };
  switch (invocation.kind) {
    case "run": {
      return run({ ...caller, options: runOptions(settings, invocation) });
    }
    case "up": {
      const options = upOptions(settings, invocation);
      return up({ ...caller, options, pid: process.pid, reloads });
    }
    case "fetch": {
      await fetchJar({ release: releaseToFetch(settings), cache: caller.cache, signal, emit });
      return EXIT_CODES.ok;
    }
    case "doctor": {
      return doctor({ ...caller, options: doctorOptions(settings) });
    }
  }
}

async function execute(invocation: CommandInvocation): Promise<number> {
  const started = performance.now();
  const emit = emitterFor(invocation.json);
  const interrupt = new AbortController();
  // The first interrupt, of any kind, stops `<command>` and Metabase cleanly. With every handler
  // gone, a second one ends mb-env at once, and the lifeline stops Metabase. `run` exits 130 for
  // it; `up`, once ready, exits 0, since a signal is how it ends.
  const onInterrupt = (signal: NodeJS.Signals): void => {
    for (const name of INTERRUPTS) {
      process.removeListener(name, onInterrupt);
    }
    emit({ type: "env.interrupt", signal });
    interrupt.abort();
  };
  for (const signal of INTERRUPTS) {
    process.on(signal, onInterrupt);
  }
  emit({ type: "env.start", v: ENV_EVENT_VERSION, command: invocation.kind });
  let code: number;
  try {
    code = await dispatch(invocation, interrupt.signal, emit);
  } catch (error) {
    code = interrupt.signal.aborted ? EXIT_CODES.interrupt : report(error, emit, invocation.kind);
  }
  emit({ type: "env.end", exit_code: code, ms: performance.now() - started });
  return code;
}

// A refusal of the arguments themselves, as text, or as events when `--json` is among them.
function refuse(argv: readonly string[], error: unknown): number {
  const started = performance.now();
  const emit = emitterFor(wantsJson(argv));
  const command = commandOf(argv);
  emit({ type: "env.start", v: ENV_EVENT_VERSION, command });
  const code = report(error, emit, command);
  emit({ type: "env.end", exit_code: code, ms: performance.now() - started });
  return code;
}

async function main(argv: readonly string[]): Promise<number> {
  let invocation: Invocation;
  try {
    invocation = parseInvocation(argv);
  } catch (error) {
    return refuse(argv, error);
  }
  if (invocation.kind === "help") {
    process.stdout.write(helpText(invocation.topic));
    return EXIT_CODES.ok;
  }
  if (invocation.kind === "version") {
    process.stdout.write(`${packageJson.version}\n`);
    return EXIT_CODES.ok;
  }
  return execute(invocation);
}

process.exit(await main(process.argv.slice(2)));
