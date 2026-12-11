#!/usr/bin/env node
import { errorMessage } from "@metabase/client";

import { parseInvocation, USAGE } from "./args";
import { run } from "./run";
import { EXIT_CODES, exitCodeFor, StageError } from "./stage";
import { RELOAD, up } from "./up";

const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const RELOAD_SIGNAL = "SIGUSR1";
const MS_PER_SECOND = 1_000;

// Listened for before anything else runs: with no listener, Node opens its inspector on SIGUSR1,
// through which any local process could run code inside mb-env, which holds the license token and
// the database secrets. Only `up` acts on it.
const reloads = new EventTarget();
process.on(RELOAD_SIGNAL, () => reloads.dispatchEvent(new Event(RELOAD)));

// Status goes to stderr, so `<command>` keeps stdout.
function say(line: string): void {
  process.stderr.write(`mb-env: ${line}\n`);
}

function report(error: unknown): number {
  const stage = error instanceof StageError ? `${error.stage} failed: ` : "";
  say(`${stage}${errorMessage(error)}`);
  return exitCodeFor(error);
}

// The first interrupt stops `<command>` and Metabase cleanly. With the handler gone, a second one
// ends mb-env at once, and the lifeline stops Metabase.
async function interruptible(work: (signal: AbortSignal) => Promise<number>): Promise<number> {
  const started = performance.now();
  const interrupt = new AbortController();
  for (const signal of INTERRUPTS) {
    process.once(signal, () => {
      say(`${signal} received, stopping`);
      interrupt.abort();
    });
  }
  let code: number;
  try {
    code = await work(interrupt.signal);
  } catch (error) {
    code = interrupt.signal.aborted ? EXIT_CODES.interrupt : report(error);
  }
  const seconds = ((performance.now() - started) / MS_PER_SECOND).toFixed(1);
  say(`exit ${String(code)} after ${seconds}s`);
  return code;
}

async function main(argv: readonly string[]): Promise<number> {
  try {
    const invocation = parseInvocation(argv);
    if (invocation.kind === "help") {
      process.stdout.write(USAGE);
      return EXIT_CODES.ok;
    }
    const caller = { cwd: process.cwd(), env: process.env, platform: process.platform, say };
    if (invocation.kind === "run") {
      const { options } = invocation;
      return await interruptible((signal) => run({ ...caller, options, signal }));
    }
    const { options } = invocation;
    return await interruptible((signal) =>
      up({ ...caller, options, signal, pid: process.pid, reloads }),
    );
  } catch (error) {
    return report(error);
  }
}

process.exit(await main(process.argv.slice(2)));
