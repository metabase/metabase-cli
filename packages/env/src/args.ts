import { parseArgs } from "node:util";

import { parseSecretRef, type SecretRef } from "./secret-ref";
import { StageError } from "./stage";

export const USAGE = `Usage: mb-env run --jar <path> --sha256 <hex> [--content git:<ref> | --content file:<path>]
                  [--db <name>=<reference>]... [--boot-timeout <time>] -- <command> [args...]

Boots a throwaway Enterprise Metabase from the jar, connects the databases, loads the content through
remote sync, runs <command> with MB_URL and MB_API_KEY set to it, then stops it and deletes its folder.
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

Exit codes: 0 ok, 1 unclassified, 2 usage, 3 check, 5 Metabase, 6 setup, 7 import, 10 command failed, 130 interrupted.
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
const COMMAND_SEPARATOR = "--";
// The place of the first option among mb-env's arguments, after `run`.
const FIRST_FLAG_PLACE = 2;
const RUN = "run";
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

export interface RunOptions {
  jar: string;
  sha256: string;
  // Null starts Metabase empty.
  content: ContentSource | null;
  databases: DatabaseFlag[];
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

type Invocation = HelpInvocation | RunInvocation;

const FLAGS = {
  jar: { type: "string" },
  sha256: { type: "string" },
  content: { type: "string" },
  db: { type: "string", multiple: true },
  "boot-timeout": { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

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
  if (subcommand !== RUN) {
    throw usageError(`the first argument is not a command; mb-env has one: ${RUN}`);
  }
  const values = parseFlags(flags);
  if (values.help === true) {
    return { kind: "help" };
  }
  const [command, ...commandArgs] = split === -1 ? [] : argv.slice(split + 1);
  if (command === undefined || command === "") {
    throw usageError(`missing ${COMMAND_SEPARATOR} <command> after the options`);
  }
  return {
    kind: "run",
    options: {
      jar: required(values.jar, "--jar"),
      sha256: sha256Of(required(values.sha256, "--sha256")),
      content: values.content === undefined ? null : contentSourceOf(values.content),
      databases: databasesOf(values.db ?? []),
      bootTimeoutMs:
        values["boot-timeout"] === undefined
          ? DEFAULT_BOOT_TIMEOUT_MS
          : durationMs(values["boot-timeout"]),
      command,
      commandArgs,
    },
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
        `${place} is not an option; mb-env run takes only options before ${COMMAND_SEPARATOR}`,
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
    throw usageError(`${place} is not an option mb-env run takes`);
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
