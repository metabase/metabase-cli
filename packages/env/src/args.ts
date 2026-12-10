import { parseArgs } from "node:util";

import { StageError } from "./stage";

export const USAGE = `Usage: mb-env run --jar <path> --sha256 <hex> [--content git:<ref>] [--boot-timeout <time>] -- <command> [args...]

Boots a throwaway Enterprise Metabase from the jar, loads the commit <ref> names through remote sync,
runs <command> with MB_URL and MB_API_KEY set to it, then stops it and deletes its folder.
The license token is read from MB_PREMIUM_EMBEDDING_TOKEN.

  --jar <path>           A local Metabase Enterprise jar
  --sha256 <hex>         The jar's SHA-256; a mismatch exits 3
  --content git:<ref>    One commit of the content repo in the working directory; without it, Metabase starts empty
  --boot-timeout <time>  How long Metabase may take to become healthy, as 90s, 5m or 1h (default 5m)

Exit codes: 0 ok, 1 unclassified, 2 usage, 3 check, 5 Metabase, 6 setup, 7 import, 10 command failed, 130 interrupted.
`;

const DEFAULT_BOOT_TIMEOUT_MS = 5 * 60_000;
const SHA256_HEX = /^[0-9a-f]{64}$/i;
const GIT_PREFIX = "git:";
const DURATION = /^([1-9][0-9]*)(s|m|h)$/;
const UNIT_MS = { s: 1_000, m: 60_000, h: 3_600_000 } as const;
const COMMAND_SEPARATOR = "--";

export interface RunOptions {
  jar: string;
  sha256: string;
  // A git revision in the working directory's repository; null starts Metabase empty.
  contentRef: string | null;
  bootTimeoutMs: number;
  command: string;
  commandArgs: string[];
}

interface HelpInvocation {
  kind: "help";
}

interface RunInvocation {
  kind: "run";
  options: RunOptions;
}

export type Invocation = HelpInvocation | RunInvocation;

export function parseInvocation(argv: readonly string[]): Invocation {
  const split = argv.indexOf(COMMAND_SEPARATOR);
  const own = split === -1 ? argv : argv.slice(0, split);
  const [subcommand, ...flags] = own;
  if (subcommand === undefined || subcommand === "--help" || subcommand === "-h") {
    return { kind: "help" };
  }
  if (subcommand !== "run") {
    throw new StageError("usage", `unknown command "${subcommand}"; mb-env has one: run`);
  }
  const values = parseFlags(flags);
  if (values.help === true) {
    return { kind: "help" };
  }
  const [command, ...commandArgs] = split === -1 ? [] : argv.slice(split + 1);
  if (command === undefined) {
    throw new StageError("usage", "missing -- <command> after the options");
  }
  return {
    kind: "run",
    options: {
      jar: required(values.jar, "--jar"),
      sha256: sha256Of(required(values.sha256, "--sha256")),
      contentRef: values.content === undefined ? null : contentRefOf(values.content),
      bootTimeoutMs:
        values["boot-timeout"] === undefined
          ? DEFAULT_BOOT_TIMEOUT_MS
          : durationMs(values["boot-timeout"]),
      command,
      commandArgs,
    },
  };
}

const FLAGS = {
  jar: { type: "string" },
  sha256: { type: "string" },
  content: { type: "string" },
  "boot-timeout": { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

function parseFlags(flags: string[]) {
  try {
    return parseArgs({ args: flags, options: FLAGS, strict: true, allowPositionals: false }).values;
  } catch (error) {
    throw new StageError("usage", error instanceof Error ? error.message : String(error));
  }
}

function required(value: string | undefined, flag: string): string {
  if (value === undefined || value === "") {
    throw new StageError("usage", `${flag} is required`);
  }
  return value;
}

function sha256Of(text: string): string {
  if (!SHA256_HEX.test(text)) {
    throw new StageError("usage", `--sha256 takes 64 hex digits, not "${text}"`);
  }
  return text.toLowerCase();
}

function contentRefOf(text: string): string {
  const ref = text.startsWith(GIT_PREFIX) ? text.slice(GIT_PREFIX.length) : "";
  if (ref === "") {
    throw new StageError("usage", `--content takes git:<ref>, not "${text}"`);
  }
  return ref;
}

function durationMs(text: string): number {
  const match = DURATION.exec(text);
  const amount = match?.[1];
  const unit = match?.[2];
  if (amount === undefined || (unit !== "s" && unit !== "m" && unit !== "h")) {
    throw new StageError(
      "usage",
      `--boot-timeout takes a time such as 90s, 5m or 1h, not "${text}"`,
    );
  }
  return Number(amount) * UNIT_MS[unit];
}
