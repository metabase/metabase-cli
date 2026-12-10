#!/usr/bin/env node
import { errorMessage } from "@metabase/client";

import { parseInvocation, USAGE } from "./args";
import { run } from "./run";
import { EXIT_CODES, exitCodeFor, StageError } from "./stage";

const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const MS_PER_SECOND = 1000;

function say(line: string): void {
  process.stderr.write(`mb-env: ${line}\n`);
}

async function main(argv: readonly string[]): Promise<number> {
  const started = performance.now();
  const interrupt = new AbortController();
  for (const signal of INTERRUPTS) {
    process.once(signal, () => interrupt.abort());
  }
  const code = await invoke(argv, interrupt.signal);
  const seconds = ((performance.now() - started) / MS_PER_SECOND).toFixed(1);
  say(`exit ${code} after ${seconds}s`);
  return code;
}

async function invoke(argv: readonly string[], signal: AbortSignal): Promise<number> {
  try {
    const invocation = parseInvocation(argv);
    if (invocation.kind === "help") {
      process.stdout.write(USAGE);
      return EXIT_CODES.ok;
    }
    return await run(invocation.options, { signal, say });
  } catch (error) {
    if (signal.aborted) {
      say("interrupted");
      return EXIT_CODES.interrupt;
    }
    const stage = error instanceof StageError ? `${error.stage} failed: ` : "";
    say(`${stage}${errorMessage(error)}`);
    return exitCodeFor(error);
  }
}

process.exit(await main(process.argv.slice(2)));
