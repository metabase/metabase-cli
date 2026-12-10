#!/usr/bin/env node
import { errorMessage } from "@metabase/client/errors";

import { parseRequest, type RunArgs, USAGE } from "./args";
import { EXIT, type ExitCode, StageError } from "./exit";
import { run } from "./run";

const INTERRUPTS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

// Status goes to stderr, so `<command>` keeps stdout.
function status(line: string): void {
  process.stderr.write(`mb-env: ${line}\n`);
}

function exitCodeFor(error: unknown, signal: AbortSignal): ExitCode {
  if (signal.aborted) {
    return EXIT.interrupt;
  }
  return error instanceof StageError ? error.exitCode : EXIT.failure;
}

async function runTimed(args: RunArgs): Promise<ExitCode> {
  const started = performance.now();
  const controller = new AbortController();
  // The first interrupt stops `<command>` and Metabase cleanly. With the handler gone, a second
  // one ends `mb-env` at once, and the lifeline stops Metabase.
  for (const name of INTERRUPTS) {
    process.once(name, () => controller.abort());
  }
  let code: ExitCode;
  try {
    code = await run({
      args,
      cwd: process.cwd(),
      env: process.env,
      signal: controller.signal,
      status,
    });
  } catch (error) {
    code = exitCodeFor(error, controller.signal);
    status(code === EXIT.interrupt ? "interrupted" : errorMessage(error));
  }
  const elapsed = ((performance.now() - started) / 1_000).toFixed(1);
  status(`exit ${String(code)} after ${elapsed}s`);
  return code;
}

async function main(argv: readonly string[]): Promise<ExitCode> {
  try {
    const request = parseRequest(argv);
    if (request.kind === "help") {
      process.stdout.write(USAGE);
      return EXIT.ok;
    }
    return await runTimed(request.args);
  } catch (error) {
    status(errorMessage(error));
    return error instanceof StageError ? error.exitCode : EXIT.failure;
  }
}

process.exit(await main(process.argv.slice(2)));
