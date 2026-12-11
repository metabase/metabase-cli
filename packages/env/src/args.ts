import { parseArgs } from "node:util";

import { parseSecretRef, type SecretRef } from "./secret-ref";
import { StageError } from "./stage";

export const USAGE = `Usage: mb-env run --jar <path> --sha256 <hex> [options] -- <command> [args...]
       mb-env up  --jar <path> --sha256 <hex> [options] --save-profile <name>

run boots a throwaway Enterprise Metabase from the jar, connects the databases, loads the content
through remote sync, runs <command> with MB_URL and MB_API_KEY set to it, then stops it and deletes
its folder.
up boots the same Metabase and saves it as the mb profile <name>, through mb auth login, until
SIGINT, SIGTERM or SIGHUP stops it and removes the profile. SIGUSR1 loads the content again.
With --content, the license token is read from MB_PREMIUM_EMBEDDING_TOKEN.

  --jar <path>             A local Metabase Enterprise jar
  --sha256 <hex>           The jar's SHA-256; a mismatch exits 3
  --content git:<ref>      One commit of the content repo in the working directory
  --content file:<path>    The directory as it is on disk, uncommitted edits included; without --content,
                           Metabase starts empty
  --db <name>=<reference>  Connect a postgres database named <name>. <reference> says where its connection
                           URL is kept, never the URL itself: env:<VAR>, op://<vault>/<item>/<field> or
                           keychain:<service>/<account>. Repeatable
  --boot-timeout <time>    How long Metabase may take to become healthy, as 90s, 5m or 1h (default 5m)
  --save-profile <name>    up only, and required: the mb profile to save, which must not exist yet. Up to
                           64 letters, digits, ".", "_" and "-", starting with a letter or digit

Exit codes: 0 ok (up: stopped by a signal), 1 unclassified, 2 usage (up: the profile exists), 3 check,
5 Metabase, 6 setup, 7 import, 10 command failed, 130 interrupted.
`;

export const DEFAULT_BOOT_TIMEOUT_MS = 5 * 60_000;
const SHA256_HEX = /^[0-9a-f]{64}$/i;
const GIT_PREFIX = "git:";
const FILE_PREFIX = "file:";
const NAME_SEPARATOR = "=";
// Characters a URL is built from and a database name does not need: a name holding one is most
// likely a connection URL typed without its name.
const NOT_IN_A_NAME = /[:/@?#%\\\p{Cc}]/u;
const DURATION = /^([1-9][0-9]*)(s|m|h)$/;
export const MS_PER_SECOND = 1_000;
const UNIT_MS = { s: MS_PER_SECOND, m: 60 * MS_PER_SECOND, h: 3_600 * MS_PER_SECOND } as const;
// Within what a Node timer can wait, which a longer wait would overrun at once.
const MAX_BOOT_TIMEOUT_MS = 24 * UNIT_MS.h;
// Starting with a letter or digit, it never reads as a flag where `mb` is given it.
const PROFILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const COMMAND_SEPARATOR = "--";
// The place of the first option among mb-env's arguments, after `run`.
const FIRST_FLAG_PLACE = 2;
const RUN = "run";
const UP = "up";
const HELP_FLAGS: ReadonlySet<string> = new Set(["--help", "-h"]);

interface GitContentSource {
  kind: "git";
  // A git revision in the working directory's repository.
  ref: string;
}

interface FileContentSource {
  kind: "file";
  path: string;
}

export type ContentSource = GitContentSource | FileContentSource;

export interface DatabaseFlag {
  name: string;
  ref: SecretRef;
}

// What the throwaway Metabase is built from, the same for `run` and `up`.
export interface MetabaseOptions {
  jar: string;
  sha256: string;
  // Null starts Metabase empty.
  content: ContentSource | null;
  databases: DatabaseFlag[];
  bootTimeoutMs: number;
}

export interface RunOptions extends MetabaseOptions {
  command: string;
  commandArgs: string[];
}

export interface UpOptions extends MetabaseOptions {
  // The `mb` profile `up` saves, and removes when it stops.
  profile: string;
}

interface HelpInvocation {
  kind: "help";
}

interface RunInvocation {
  kind: "run";
  options: RunOptions;
}

interface UpInvocation {
  kind: "up";
  options: UpOptions;
}

type Invocation = HelpInvocation | RunInvocation | UpInvocation;

const FLAGS = {
  jar: { type: "string" },
  sha256: { type: "string" },
  content: { type: "string" },
  db: { type: "string", multiple: true },
  "boot-timeout": { type: "string" },
  "save-profile": { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

type FlagValues = ReturnType<typeof parseFlags>;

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
  if (subcommand !== RUN && subcommand !== UP) {
    throw usageError(`the first argument is not a command; mb-env has two: ${RUN} and ${UP}`);
  }
  const values = parseFlags(flags);
  if (values.help === true) {
    return { kind: "help" };
  }
  if (subcommand === UP) {
    if (split !== -1) {
      throw usageError(
        `${UP} runs no command: it serves until a signal stops it; ${RUN} takes ${COMMAND_SEPARATOR} <command>`,
      );
    }
    return {
      kind: "up",
      options: {
        ...metabaseOptionsOf(values),
        profile: profileNameOf(required(values["save-profile"], "--save-profile")),
      },
    };
  }
  if (values["save-profile"] !== undefined) {
    throw usageError(`--save-profile is for ${UP} only; ${RUN} hands its Metabase to <command>`);
  }
  const [command, ...commandArgs] = split === -1 ? [] : argv.slice(split + 1);
  if (command === undefined || command === "") {
    throw usageError(`missing ${COMMAND_SEPARATOR} <command> after the options`);
  }
  return { kind: "run", options: { ...metabaseOptionsOf(values), command, commandArgs } };
}

function metabaseOptionsOf(values: FlagValues): MetabaseOptions {
  return {
    jar: required(values.jar, "--jar"),
    sha256: sha256Of(required(values.sha256, "--sha256")),
    content: values.content === undefined ? null : contentSourceOf(values.content),
    databases: databasesOf(values.db ?? []),
    bootTimeoutMs:
      values["boot-timeout"] === undefined
        ? DEFAULT_BOOT_TIMEOUT_MS
        : durationMs(values["boot-timeout"]),
  };
}

// An argument may be a secret typed out of place, as a URL after `--db <name>`, so no refusal quotes
// one: it names the argument's place, and only the names of mb-env's own options. Node's refusals
// quote the argument, so the arguments are read loosely and refused here first, then parsed strictly.
function parseFlags(flags: string[]) {
  const { tokens } = parseArgs({
    args: flags,
    options: FLAGS,
    strict: false,
    allowPositionals: true,
    tokens: true,
  });
  for (const token of tokens) {
    const place = `argument ${String(token.index + FIRST_FLAG_PLACE)}`;
    if (token.kind === "positional") {
      throw usageError(
        `${place} is not an option; mb-env takes only options before ${COMMAND_SEPARATOR}`,
      );
    }
    if (token.kind === "option") {
      refuseMisused(token.name, token.value, token.inlineValue === true, place);
    }
  }
  try {
    return parseArgs({ args: flags, options: FLAGS, strict: true, allowPositionals: false }).values;
  } catch (error) {
    // The loose read refuses all this can. Its message would quote an argument, so only its code shows.
    const code = error instanceof Error && "code" in error ? String(error.code) : "with no code";
    throw usageError(`the options before ${COMMAND_SEPARATOR} do not parse: ${code}`);
  }
}

function isFlagName(name: string): name is keyof typeof FLAGS {
  return Object.hasOwn(FLAGS, name);
}

// A value missing, or one that starts with a dash and is not joined to its option by `=`, which
// strict parsing would take for the next option.
function lacksValue(value: string | undefined, joined: boolean): boolean {
  if (value === undefined) {
    return true;
  }
  return value.startsWith("-") && !joined;
}

// As strict parsing would: an unknown option, a value missing or one that starts with a dash and is
// not joined to its option by `=`, and a value given to a switch.
function refuseMisused(
  name: string,
  value: string | undefined,
  joined: boolean,
  place: string,
): void {
  if (!isFlagName(name)) {
    throw usageError(`${place} is not an option mb-env takes`);
  }
  const { type } = FLAGS[name];
  if (type === "string" && lacksValue(value, joined)) {
    throw usageError(`--${name} needs a value; one starting with - goes as --${name}=<value>`);
  }
  if (type === "boolean" && value !== undefined) {
    throw usageError(`--${name} takes no value`);
  }
}

function required(value: string | undefined, flag: string): string {
  if (value === undefined || value === "") {
    throw usageError(`${flag} is required`);
  }
  return value;
}

function sha256Of(text: string): string {
  if (!SHA256_HEX.test(text)) {
    throw usageError("--sha256 takes 64 hex digits");
  }
  return text.toLowerCase();
}

function profileNameOf(text: string): string {
  if (!PROFILE_NAME.test(text)) {
    throw usageError(
      `--save-profile takes up to 64 letters, digits, ".", "_" and "-", starting with a letter or digit`,
    );
  }
  return text;
}

function contentSourceOf(text: string): ContentSource {
  const ref = text.startsWith(GIT_PREFIX) ? text.slice(GIT_PREFIX.length) : "";
  if (ref !== "") {
    return { kind: "git", ref };
  }
  const path = text.startsWith(FILE_PREFIX) ? text.slice(FILE_PREFIX.length) : "";
  if (path !== "") {
    return { kind: "file", path };
  }
  throw usageError("--content takes git:<ref> or file:<path>");
}

function isDatabaseName(text: string): boolean {
  return text !== "" && text === text.trim() && !NOT_IN_A_NAME.test(text);
}

// A `--db` value may be the secret itself, typed in place of its reference, so no refusal quotes any
// part of one, its name included: each is named by its place among the `--db` flags.
function databasesOf(flags: readonly string[]): DatabaseFlag[] {
  const databases = flags.map((text, index) => {
    const which = `--db ${String(index + 1)} of ${String(flags.length)}`;
    const split = text.indexOf(NAME_SEPARATOR);
    const name = text.slice(0, split);
    if (split === -1 || !isDatabaseName(name)) {
      throw usageError(
        `${which} is not <name>=<reference>, with a name of no leading or trailing space, control character, ':', '/', '@', '?', '#', '%' or '\\'`,
      );
    }
    const ref = parseSecretRef(text.slice(split + 1));
    if (ref.kind === "refused") {
      throw usageError(`${which}: ${ref.reason}`);
    }
    return { name, ref };
  });
  const firstPlace = new Map<string, number>();
  for (const [index, { name }] of databases.entries()) {
    const first = firstPlace.get(name);
    if (first !== undefined) {
      throw usageError(`--db ${String(first + 1)} and ${String(index + 1)} name the same database`);
    }
    firstPlace.set(name, index);
  }
  return databases;
}

function durationMs(text: string): number {
  const match = DURATION.exec(text);
  const amount = match?.[1];
  const unit = match?.[2];
  if (amount === undefined || (unit !== "s" && unit !== "m" && unit !== "h")) {
    throw usageError("--boot-timeout takes a time such as 90s, 5m or 1h");
  }
  const ms = Number(amount) * UNIT_MS[unit];
  if (ms > MAX_BOOT_TIMEOUT_MS) {
    throw usageError("--boot-timeout is at most 24h");
  }
  return ms;
}

function usageError(message: string): StageError {
  return new StageError("usage", `${message}\n\n${USAGE}`);
}
