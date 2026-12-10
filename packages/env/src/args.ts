import { parseArgs } from "node:util";

import { EXIT, StageError } from "./exit";

export const USAGE = `Usage: mb-env run --jar <path> --sha256 <hex> [--content git:<ref>] [--boot-timeout <time>] -- <command> [args...]

Boots a throwaway Metabase from <path>, loads the commit <ref> names into it, runs <command> with
MB_URL and MB_API_KEY set to that Metabase, and stops it when <command> exits.

  --jar <path>           An Enterprise Metabase jar
  --sha256 <hex>         The jar's SHA-256; a mismatch exits 3
  --content git:<ref>    A commit of the current directory's repository; without it Metabase starts empty
  --boot-timeout <time>  How long Metabase may take to become healthy, such as 90s or 5m (default 5m)
`;

export const DEFAULT_BOOT_TIMEOUT_MS = 5 * 60_000;

export interface RunArgs {
  jar: string;
  sha256: string;
  gitRef: string | null;
  bootTimeoutMs: number;
  command: string;
  commandArgs: string[];
}

export interface HelpRequest {
  kind: "help";
}

export interface RunRequest {
  kind: "run";
  args: RunArgs;
}

export type Request = HelpRequest | RunRequest;

const RUN_COMMAND = "run";
const COMMAND_SEPARATOR = "--";
const HELP_FLAGS: ReadonlySet<string> = new Set(["--help", "-h"]);
const GIT_PREFIX = "git:";
const SHA256_HEX = /^[0-9a-f]{64}$/i;
const DURATION = /^(\d+)(ms|s|m)$/;
const UNIT_MS = { ms: 1, s: 1_000, m: 60_000 } as const;

const OPTIONS = {
  jar: { type: "string" },
  sha256: { type: "string" },
  content: { type: "string" },
  "boot-timeout": { type: "string" },
} as const;

export function parseRequest(argv: readonly string[]): Request {
  const separator = argv.indexOf(COMMAND_SEPARATOR);
  const own = separator === -1 ? argv : argv.slice(0, separator);
  if (own.length === 0 || own.some((arg) => HELP_FLAGS.has(arg))) {
    return { kind: "help" };
  }
  const [subcommand, ...flags] = own;
  if (subcommand !== RUN_COMMAND) {
    throw usageError(`unknown command "${subcommand}"`);
  }
  const [command, ...commandArgs] = separator === -1 ? [] : argv.slice(separator + 1);
  if (command === undefined) {
    throw usageError(`run needs a command after "${COMMAND_SEPARATOR}"`);
  }
  const { values } = parseFlags(flags);
  return {
    kind: "run",
    args: {
      jar: required(values.jar, "--jar"),
      sha256: parseSha256(required(values.sha256, "--sha256")),
      gitRef: values.content === undefined ? null : parseContent(values.content),
      bootTimeoutMs:
        values["boot-timeout"] === undefined
          ? DEFAULT_BOOT_TIMEOUT_MS
          : parseDuration(values["boot-timeout"]),
      command,
      commandArgs,
    },
  };
}

function parseFlags(flags: string[]) {
  try {
    return parseArgs({ args: flags, options: OPTIONS, strict: true, allowPositionals: false });
  } catch (error) {
    // `parseArgs` throws only for the arguments it was given.
    throw usageError(error instanceof Error ? error.message : String(error));
  }
}

function required(value: string | undefined, flag: string): string {
  if (value === undefined || value === "") {
    throw usageError(`${flag} is required`);
  }
  return value;
}

function parseSha256(value: string): string {
  if (!SHA256_HEX.test(value)) {
    throw usageError(`--sha256 takes 64 hex digits, got "${value}"`);
  }
  return value.toLowerCase();
}

function parseContent(value: string): string {
  const ref = value.startsWith(GIT_PREFIX) ? value.slice(GIT_PREFIX.length) : "";
  if (ref === "") {
    throw usageError(`--content takes git:<ref>, got "${value}"`);
  }
  return ref;
}

function parseDuration(value: string): number {
  const match = DURATION.exec(value);
  const amount = match?.[1];
  const unit = match?.[2];
  if (amount === undefined || (unit !== "ms" && unit !== "s" && unit !== "m")) {
    throw usageError(`--boot-timeout takes a time such as 90s or 5m, got "${value}"`);
  }
  const ms = Number(amount) * UNIT_MS[unit];
  if (ms === 0) {
    throw usageError("--boot-timeout must be longer than 0");
  }
  return ms;
}

function usageError(message: string): StageError {
  return new StageError(EXIT.usage, `${message}\n\n${USAGE}`);
}
