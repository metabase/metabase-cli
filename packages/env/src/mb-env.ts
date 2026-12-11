#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";

import { errorMessage } from "@metabase/client";

import {
  doctorOptions,
  type Invocation,
  parseInvocation,
  releaseToFetch,
  runOptions,
  USAGE,
} from "./args";
import { withConfig } from "./config";
import { doctor } from "./doctor";
import { createEmitter, type Emit, ENV_EVENT_VERSION, type EnvEvent, eventText } from "./events";
import { fetchJar } from "./fetch";
import { cacheDir } from "./pins";
import { run } from "./run";
import { EXIT_CODES, exitCodeFor, StageError } from "./stage";

const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

type Command = Exclude<Invocation, { kind: "help" }>;

// mb-env's own output goes to stderr, text or JSON, so `<command>` keeps stdout.
function writeText(event: EnvEvent): void {
  const text = eventText(event);
  if (text !== null) {
    process.stderr.write(`mb-env: ${text}\n`);
  }
}

function writeJson(event: EnvEvent): void {
  process.stderr.write(`${JSON.stringify(event)}\n`);
}

function report(error: unknown, emit: Emit): number {
  const stage = error instanceof StageError ? error.stage : null;
  emit({ type: "env.error", stage, message: errorMessage(error) });
  return exitCodeFor(error);
}

async function dispatch(invocation: Command, signal: AbortSignal, emit: Emit): Promise<number> {
  const settings = await withConfig(invocation.config, invocation.settings);
  const cwd = process.cwd();
  const env = process.env;
  const cache = cacheDir(env, homedir(), process.platform);
  switch (invocation.kind) {
    case "run": {
      const options = runOptions(settings, invocation);
      return run({ options, cwd, env, cache, signal, emit });
    }
    case "fetch": {
      await fetchJar({ release: releaseToFetch(settings), cache, signal, emit });
      return EXIT_CODES.ok;
    }
    case "doctor": {
      return doctor({ options: doctorOptions(settings), cwd, env, cache, emit });
    }
  }
}

async function execute(invocation: Command): Promise<number> {
  const started = performance.now();
  const emit = createEmitter({
    job: randomUUID(),
    now: () => new Date(),
    write: invocation.json ? writeJson : writeText,
  });
  const interrupt = new AbortController();
  // The first interrupt, of any kind, stops `<command>` and Metabase cleanly. With every handler
  // gone, a second one ends mb-env at once, and the lifeline stops Metabase.
  const onInterrupt = (): void => {
    for (const signal of INTERRUPTS) {
      process.removeListener(signal, onInterrupt);
    }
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
    code = interrupt.signal.aborted ? EXIT_CODES.interrupt : report(error, emit);
  }
  // A Ctrl-C reaches `<command>` too, which may exit before mb-env's own handler runs; the stop
  // that follows lets the handler run, so the interrupt still decides the code.
  if (interrupt.signal.aborted) {
    emit({ type: "env.interrupted" });
    code = EXIT_CODES.interrupt;
  }
  emit({ type: "env.end", exit_code: code, ms: performance.now() - started });
  return code;
}

// An error in the arguments comes before `--json` is known to hold, so it is text.
async function main(argv: readonly string[]): Promise<number> {
  let invocation: Invocation;
  try {
    invocation = parseInvocation(argv);
  } catch (error) {
    const stage = error instanceof StageError ? `${error.stage} failed: ` : "";
    process.stderr.write(`mb-env: ${stage}${errorMessage(error)}\n`);
    return exitCodeFor(error);
  }
  if (invocation.kind === "help") {
    process.stdout.write(USAGE);
    return EXIT_CODES.ok;
  }
  return execute(invocation);
}

process.exit(await main(process.argv.slice(2)));
