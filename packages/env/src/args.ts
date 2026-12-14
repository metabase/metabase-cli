import { parseArgs } from "node:util";

import type { Settings } from "./config";
import type { DoctorOptions } from "./doctor";
import type { JarChoice } from "./jar";
import { parseRelease, type Release } from "./pins";
import { parseSecretRef, type SecretRef } from "./secret-ref";
import { StageError } from "./stage";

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
const BOOT_TIMEOUT_RANGE = "--boot-timeout must be between 1s and 24h (for example 90s, 5m or 1h)";
// Starting with a letter or digit, it never reads as a flag where `mb` is given it.
const PROFILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const COMMAND_SEPARATOR = "--";
// The place of the first option among mb-env's arguments, after the command.
const FIRST_FLAG_PLACE = 2;
const RUN = "run";
const UP = "up";
const HELP = "help";
const JSON_FLAG = "--json";
const HELP_FLAGS: ReadonlySet<string> = new Set(["--help", "-h"]);
const VERSION_FLAGS: ReadonlySet<string> = new Set(["--version", "-V"]);

const FLAGS = {
  metabase: { type: "string" },
  jar: { type: "string" },
  sha256: { type: "string" },
  content: { type: "string" },
  db: { type: "string", multiple: true },
  "boot-timeout": { type: "string" },
  "save-profile": { type: "string" },
  config: { type: "string" },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

// The settings each command takes from flags; every one takes --config, --json and --help, and only
// `up` takes --save-profile.
const SETTING_FLAGS = {
  run: new Set(["metabase", "jar", "sha256", "content", "db", "boot-timeout"]),
  up: new Set(["metabase", "jar", "sha256", "content", "db", "boot-timeout"]),
  fetch: new Set(["metabase"]),
  doctor: new Set(["metabase", "jar", "sha256", "db"]),
} as const satisfies Record<string, ReadonlySet<string>>;

export type Subcommand = keyof typeof SETTING_FLAGS;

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
  jar: JarChoice;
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

// mb-env's own help for a null topic, else the command's.
interface HelpInvocation {
  kind: "help";
  topic: Subcommand | null;
}

interface VersionInvocation {
  kind: "version";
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

export interface UpInvocation extends Requested {
  kind: "up";
  profile: string;
}

interface FetchInvocation extends Requested {
  kind: "fetch";
}

interface DoctorInvocation extends Requested {
  kind: "doctor";
}

// A command mb-env carries out, rather than help or its version.
export type CommandInvocation = RunInvocation | UpInvocation | FetchInvocation | DoctorInvocation;

export type Invocation = HelpInvocation | VersionInvocation | CommandInvocation;

function isSubcommand(text: string): text is Subcommand {
  return Object.hasOwn(SETTING_FLAGS, text);
}

// The command the arguments name, whose help a usage error points to, or null.
export function commandOf(argv: readonly string[]): Subcommand | null {
  const [first] = argv;
  return first !== undefined && isSubcommand(first) ? first : null;
}

// Whether `--json` is among mb-env's own arguments, so even a refusal of them is an event.
export function wantsJson(argv: readonly string[]): boolean {
  const split = argv.indexOf(COMMAND_SEPARATOR);
  return (split === -1 ? argv : argv.slice(0, split)).includes(JSON_FLAG);
}

export function parseInvocation(argv: readonly string[]): Invocation {
  const split = argv.indexOf(COMMAND_SEPARATOR);
  const own = split === -1 ? argv : argv.slice(0, split);
  const [subcommand, ...flags] = own;
  // A command with no subcommand before it is a CI step missing `run`: it must fail, not pass.
  if (subcommand === undefined) {
    if (split === -1) {
      return { kind: "help", topic: null };
    }
    throw usageError(`missing "${RUN}" before "${COMMAND_SEPARATOR}"`);
  }
  if (HELP_FLAGS.has(subcommand)) {
    return { kind: "help", topic: null };
  }
  if (VERSION_FLAGS.has(subcommand)) {
    return { kind: "version" };
  }
  if (subcommand === HELP) {
    return helpOf(flags);
  }
  if (!isSubcommand(subcommand)) {
    throw usageError(
      `the first argument is not a command; mb-env has four: ${Object.keys(SETTING_FLAGS).join(", ")}`,
    );
  }
  const { help, config, json, "save-profile": profile, ...settings } = parseFlags(flags);
  if (help === true) {
    return { kind: "help", topic: subcommand };
  }
  const refused = Object.keys(settings).find((flag) => !SETTING_FLAGS[subcommand].has(flag));
  if (refused !== undefined) {
    throw usageError(`${subcommand} takes no --${refused}`);
  }
  const requested = { settings, config: config ?? null, json: json === true };
  if (subcommand === UP) {
    if (split !== -1) {
      throw usageError(
        `${UP} runs no command: it serves until a signal stops it; ${RUN} takes ${COMMAND_SEPARATOR} <command>`,
      );
    }
    return {
      kind: "up",
      ...requested,
      profile: profileNameOf(required(profile, "--save-profile")),
    };
  }
  if (profile !== undefined) {
    const instead =
      subcommand === RUN
        ? `${RUN} hands its Metabase to <command>`
        : `${subcommand} saves no profile`;
    throw usageError(`--save-profile is for ${UP} only; ${instead}`);
  }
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

function helpOf(args: readonly string[]): HelpInvocation {
  const [topic, ...rest] = args;
  if (topic === undefined) {
    return { kind: "help", topic: null };
  }
  if (rest.length === 0 && asksForOwnHelp(topic)) {
    return { kind: "help", topic: null };
  }
  if (!isSubcommand(topic) || rest.length > 0) {
    throw usageError(`help takes one command: ${Object.keys(SETTING_FLAGS).join(", ")}`);
  }
  return { kind: "help", topic };
}

// `help --help`, `help -h` and `help help`: mb-env's own help is the page that lists `help`.
function asksForOwnHelp(topic: string): boolean {
  return topic === HELP || HELP_FLAGS.has(topic);
}

// The run the settings describe, flags and config file together.
export function runOptions(settings: Settings, invocation: RunInvocation): RunOptions {
  return {
    ...metabaseOptionsOf(settings),
    command: invocation.command,
    commandArgs: invocation.commandArgs,
  };
}

export function upOptions(settings: Settings, invocation: UpInvocation): UpOptions {
  return { ...metabaseOptionsOf(settings), profile: invocation.profile };
}

export function releaseToFetch(settings: Settings): Release {
  if (settings.metabase === undefined) {
    throw usageError("fetch needs --metabase <release>, or a --config that sets metabase");
  }
  return parseRelease(settings.metabase);
}

// A literal connection URL in `--db` or a config's `db` is refused here as it is for a run.
export function doctorOptions(settings: Settings): DoctorOptions {
  const namesJar =
    settings.metabase !== undefined || settings.jar !== undefined || settings.sha256 !== undefined;
  const databases = databasesOf(settings.db ?? []);
  return {
    jar: namesJar ? jarChoice(settings) : null,
    usesOp: databases.some(({ ref }) => ref.kind === "op"),
  };
}

function metabaseOptionsOf(settings: Settings): MetabaseOptions {
  return {
    jar: jarChoice(settings),
    content: settings.content === undefined ? null : contentSourceOf(settings.content),
    databases: databasesOf(settings.db ?? []),
    bootTimeoutMs:
      settings["boot-timeout"] === undefined
        ? DEFAULT_BOOT_TIMEOUT_MS
        : durationMs(settings["boot-timeout"]),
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
// part of one, its name included: each is named by its place among the `--db` flags, or among a
// config's `db` entries, which are read the same way.
function databasesOf(flags: readonly string[]): DatabaseFlag[] {
  const databases = flags.map((text, index) => {
    const which =
      flags.length === 1 ? "--db" : `--db ${String(index + 1)} of ${String(flags.length)}`;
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
    throw usageError(BOOT_TIMEOUT_RANGE);
  }
  const ms = Number(amount) * UNIT_MS[unit];
  if (ms > MAX_BOOT_TIMEOUT_MS) {
    throw usageError(BOOT_TIMEOUT_RANGE);
  }
  return ms;
}

// One line, which `mb-env <command> --help` explains.
function usageError(message: string): StageError {
  return new StageError("usage", message);
}
