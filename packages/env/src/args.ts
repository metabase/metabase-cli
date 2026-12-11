import { parseArgs } from "node:util";

import { errorMessage } from "@metabase/client";

import type { Settings } from "./config";
import type { DoctorOptions } from "./doctor";
import type { JarChoice } from "./jar";
import { parseRelease, type Release, RELEASES } from "./pins";
import { StageError } from "./stage";

export const USAGE = `Usage:
  mb-env run    (--metabase <release> | --jar <path> --sha256 <hex>) [options] -- <command> [args...]
  mb-env fetch  --metabase <release> [--json]
  mb-env fetch  --config <file> [--json]
  mb-env doctor [--metabase <release> | --jar <path> --sha256 <hex>] [--config <file>] [--json]

run boots a throwaway Enterprise Metabase from the jar, loads the commit <ref> names through remote
sync, runs <command> with MB_URL and MB_API_KEY set to it, then stops it and deletes its folder.
With --content, the license token is read from MB_PREMIUM_EMBEDDING_TOKEN.
fetch downloads a pinned release's jar into the cache, $XDG_CACHE_HOME/mb-env, else
~/Library/Caches/mb-env on macOS and ~/.cache/mb-env elsewhere, and checks its SHA-256.
doctor checks what a run needs: java, the license token, the jar, mb, and op for an op:// reference.

  --metabase <release>   A pinned release, from the cache that fetch fills: ${RELEASES.join(", ")}
  --jar <path>           A local Metabase Enterprise jar
  --sha256 <hex>         The jar's SHA-256; a mismatch exits 3
  --content git:<ref>    One commit of the content repo in the working directory; without it, Metabase starts empty
  --boot-timeout <time>  How long Metabase may take to become healthy, as 90s, 5m or 1h (default 5m)
  --config <file>        A YAML file setting any of metabase, jar, sha256, content and boot-timeout; a flag overrides it
  --json                 Writes one JSON event per line to stderr instead of text

Exit codes: 0 ok, 1 unclassified, 2 usage, 3 check, 4 fetch, 5 Metabase, 6 setup, 7 import, 10 command failed, 130 interrupted.
`;

export const DEFAULT_BOOT_TIMEOUT_MS = 5 * 60_000;
const SHA256_HEX = /^[0-9a-f]{64}$/i;
const GIT_PREFIX = "git:";
const OP_REFERENCE = "=op://";
const DURATION = /^([1-9][0-9]*)(s|m|h)$/;
export const MS_PER_SECOND = 1_000;
const UNIT_MS = { s: MS_PER_SECOND, m: 60 * MS_PER_SECOND, h: 3_600 * MS_PER_SECOND } as const;
// Within what a Node timer can wait, which a longer wait would overrun at once.
const MAX_BOOT_TIMEOUT_MS = 24 * UNIT_MS.h;
const COMMAND_SEPARATOR = "--";
const RUN = "run";
const HELP_FLAGS: ReadonlySet<string> = new Set(["--help", "-h"]);

const FLAGS = {
  metabase: { type: "string" },
  jar: { type: "string" },
  sha256: { type: "string" },
  content: { type: "string" },
  "boot-timeout": { type: "string" },
  config: { type: "string" },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

// The setting flags each command takes; every one takes --config, --json and --help.
const SETTING_FLAGS = {
  run: new Set(["metabase", "jar", "sha256", "content", "boot-timeout"]),
  fetch: new Set(["metabase"]),
  doctor: new Set(["metabase", "jar", "sha256"]),
} as const satisfies Record<string, ReadonlySet<string>>;

type Subcommand = keyof typeof SETTING_FLAGS;

export interface RunOptions {
  jar: JarChoice;
  // A git revision in the working directory's repository; null starts Metabase empty.
  contentRef: string | null;
  bootTimeoutMs: number;
  command: string;
  commandArgs: string[];
}

interface HelpInvocation {
  kind: "help";
}

// What the flags said, before a config file is laid under them.
interface Requested {
  settings: Settings;
  config: string | null;
  json: boolean;
}

export interface RunInvocation extends Requested {
  kind: "run";
  command: string;
  commandArgs: string[];
}

interface FetchInvocation extends Requested {
  kind: "fetch";
}

interface DoctorInvocation extends Requested {
  kind: "doctor";
}

export type Invocation = HelpInvocation | RunInvocation | FetchInvocation | DoctorInvocation;

function isSubcommand(text: string): text is Subcommand {
  return Object.hasOwn(SETTING_FLAGS, text);
}

export function parseInvocation(argv: readonly string[]): Invocation {
  const split = argv.indexOf(COMMAND_SEPARATOR);
  const own = split === -1 ? argv : argv.slice(0, split);
  const [subcommand, ...flags] = own;
  // A command with no subcommand before it is a CI step missing `run`: it must fail, not pass.
  if (subcommand === undefined) {
    if (split === -1) {
      return { kind: "help" };
    }
    throw usageError(`missing "${RUN}" before "${COMMAND_SEPARATOR}"`);
  }
  if (HELP_FLAGS.has(subcommand)) {
    return { kind: "help" };
  }
  if (!isSubcommand(subcommand)) {
    const commands = Object.keys(SETTING_FLAGS).join(", ");
    throw usageError(`unknown command "${subcommand}"; mb-env has ${commands}`);
  }
  const { help, config, json, ...settings } = parseFlags(flags);
  if (help === true) {
    return { kind: "help" };
  }
  const refused = Object.keys(settings).find((flag) => !SETTING_FLAGS[subcommand].has(flag));
  if (refused !== undefined) {
    throw usageError(`${subcommand} takes no --${refused}`);
  }
  const requested = { settings, config: config ?? null, json: json === true };
  if (subcommand !== RUN) {
    if (split !== -1) {
      throw usageError(`${subcommand} runs no command, so it takes no ${COMMAND_SEPARATOR}`);
    }
    return { kind: subcommand, ...requested };
  }
  const [command, ...commandArgs] = split === -1 ? [] : argv.slice(split + 1);
  if (command === undefined || command === "") {
    throw usageError(`missing ${COMMAND_SEPARATOR} <command> after the options`);
  }
  return { kind: "run", ...requested, command, commandArgs };
}

function parseFlags(flags: string[]) {
  try {
    return parseArgs({ args: flags, options: FLAGS, strict: true, allowPositionals: false }).values;
  } catch (error) {
    // `parseArgs` throws only for the arguments it was given.
    throw usageError(errorMessage(error));
  }
}

// The run the settings describe, flags and config file together.
export function runOptions(settings: Settings, invocation: RunInvocation): RunOptions {
  if (settings.db !== undefined) {
    throw usageError("the config's db needs --db, which this mb-env does not have yet");
  }
  return {
    jar: jarChoice(settings),
    contentRef: settings.content === undefined ? null : contentRefOf(settings.content),
    bootTimeoutMs:
      settings["boot-timeout"] === undefined
        ? DEFAULT_BOOT_TIMEOUT_MS
        : durationMs(settings["boot-timeout"]),
    command: invocation.command,
    commandArgs: invocation.commandArgs,
  };
}

export function releaseToFetch(settings: Settings): Release {
  if (settings.metabase === undefined) {
    throw usageError("fetch needs --metabase <release>, or a --config that sets metabase");
  }
  return parseRelease(settings.metabase);
}

export function doctorOptions(settings: Settings): DoctorOptions {
  const namesJar =
    settings.metabase !== undefined || settings.jar !== undefined || settings.sha256 !== undefined;
  return {
    jar: namesJar ? jarChoice(settings) : null,
    usesOp: settings.db !== undefined && settings.db.some((entry) => entry.includes(OP_REFERENCE)),
  };
}

function jarChoice(settings: Settings): JarChoice {
  if (settings.metabase !== undefined) {
    if (settings.jar !== undefined || settings.sha256 !== undefined) {
      throw usageError("--metabase names a pinned jar, so it takes no --jar or --sha256");
    }
    return { kind: "release", release: parseRelease(settings.metabase) };
  }
  if (settings.jar === undefined && settings.sha256 === undefined) {
    throw usageError("--metabase <release>, or --jar <path> with --sha256 <hex>, is required");
  }
  return {
    kind: "file",
    path: required(settings.jar, "--jar"),
    sha256: sha256Of(required(settings.sha256, "--sha256")),
  };
}

function required(value: string | undefined, flag: string): string {
  if (value === undefined || value === "") {
    throw usageError(`${flag} is required`);
  }
  return value;
}

function sha256Of(text: string): string {
  if (!SHA256_HEX.test(text)) {
    throw usageError(`--sha256 takes 64 hex digits, not "${text}"`);
  }
  return text.toLowerCase();
}

function contentRefOf(text: string): string {
  const ref = text.startsWith(GIT_PREFIX) ? text.slice(GIT_PREFIX.length) : "";
  if (ref === "") {
    throw usageError(`--content takes git:<ref>, not "${text}"`);
  }
  return ref;
}

function durationMs(text: string): number {
  const match = DURATION.exec(text);
  const amount = match?.[1];
  const unit = match?.[2];
  if (amount === undefined || (unit !== "s" && unit !== "m" && unit !== "h")) {
    throw usageError(`--boot-timeout takes a time such as 90s, 5m or 1h, not "${text}"`);
  }
  const ms = Number(amount) * UNIT_MS[unit];
  if (ms > MAX_BOOT_TIMEOUT_MS) {
    throw usageError(`--boot-timeout is at most 24h, not "${text}"`);
  }
  return ms;
}

function usageError(message: string): StageError {
  return new StageError("usage", `${message}\n\n${USAGE}`);
}
