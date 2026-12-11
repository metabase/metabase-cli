#!/usr/bin/env node
import { errorMessage } from "@metabase/client";

import { parseInvocation, type RunOptions, USAGE } from "./args";
import { run } from "./run";
import { EXIT_CODES, exitCodeFor, StageError } from "./stage";

const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const MS_PER_SECOND = 1_000;

// Status goes to stderr, so `<command>` keeps stdout.
function say(line: string): void {
  process.stderr.write(`mb-env: ${line}\n`);
}

function report(error: unknown): number {
  const stage = error instanceof StageError ? `${error.stage} failed: ` : "";
  say(`${stage}${errorMessage(error)}`);
  return exitCodeFor(error);
}

async function runTimed(options: RunOptions): Promise<number> {
  const started = performance.now();
  const interrupt = new AbortController();
  // The first interrupt stops `<command>` and Metabase cleanly. With the handler gone, a second
  // one ends mb-env at once, and the lifeline stops Metabase.
  for (const signal of INTERRUPTS) {
    process.once(signal, () => interrupt.abort());
  }
  let code: number;
  try {
    code = await run({
      options,
      cwd: process.cwd(),
      env: process.env,
      platform: process.platform,
      signal: interrupt.signal,
      say,
    });
  } catch (error) {
    code = interrupt.signal.aborted ? EXIT_CODES.interrupt : report(error);
  }
  // A Ctrl-C reaches `<command>` too, which may exit before mb-env's own handler runs; the stop
  // that follows lets the handler run, so the interrupt still decides the code.
  if (interrupt.signal.aborted) {
    say("interrupted");
    code = EXIT_CODES.interrupt;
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
    return await runTimed(invocation.options);
  } catch (error) {
    return report(error);
  }
}

process.exit(await main(process.argv.slice(2)));
