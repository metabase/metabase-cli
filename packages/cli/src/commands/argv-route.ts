import { parseArgs } from "citty";
import type { CommandDef, SubCommandsDef } from "citty";

import { closestName, didYouMean } from "../core/did-you-mean";
import { breadcrumbOf, HELP_FLAGS, walkCommandPath } from "../output/help";
import {
  isFlagToken,
  parseFlagToken,
  readArgv,
  resolveCitty,
  toAliasArray,
} from "../runtime/citty";
import { CodedConfigError } from "../runtime/coded-config-error";
import { CLI_NAME } from "../runtime/command-help";

import { formatFlags } from "./flags";
import { GLOBAL_FLAG_ARGS, GLOBAL_FLAG_SPELLINGS, hoistGlobalFlags } from "./global-flags";

// Top-level commands that a released CLI had and this one lacks, each with the hint that names
// its successor.
const REMOVED_COMMANDS: ReadonlyMap<string, string> = new Map([
  ["transform-test", "use mb test, such as mb test list --type transform"],
]);

// Verbs other CLIs use, each with this CLI's verbs for it in order of preference: the first one a
// group has is suggested in its place.
const VERB_SYNONYMS: ReadonlyMap<string, readonly string[]> = new Map([
  ["show", ["get"]],
  ["view", ["get"]],
  ["info", ["get"]],
  ["ls", ["list"]],
  ["cp", ["copy"]],
  ["rm", ["delete", "archive"]],
  ["remove", ["delete", "archive"]],
]);

interface HelpRoute {
  kind: "help";
  command: CommandDef;
  parent: CommandDef | undefined;
  breadcrumb: string;
}

interface UnknownCommandRoute {
  kind: "unknown-command";
  error: CodedConfigError;
}

// A command group named without one of its commands, which citty answers with the group's help.
// `commandPath` names the group alone, without the flags typed around it.
interface GroupRoute {
  kind: "group";
  error: CodedConfigError;
  commandPath: string[];
}

interface RunRoute {
  kind: "run";
}

type ArgvRoute = HelpRoute | UnknownCommandRoute | GroupRoute | RunRoute;

// What the entry does with the argv as typed, before citty reads it. The walk skips global flags
// and their values at every command, so `mb card --format json` names the group, as
// `mb card --format=json` does. Under help a global flag can sit anywhere in the verb chain, such as
// `mb card --format json --help`, with no hoisting to part a flag from its value; on a run, citty
// reads the value of one inside the chain as a command, so the run names the flag. A token right
// after a flag may be a value the flag was meant to take, such as
// `mb test --id transform-test:7 get --help` or a misspelled `--apikey <key>`, so it is never
// echoed: help names the command reached so far, and a run names the flag. A help flag takes no
// value, unless it follows a flag that may take it as one. citty's help resolver reads none of
// these rules, so the help printed is that of the command the walk reached.
export async function routeArgv(root: CommandDef, argv: readonly string[]): Promise<ArgvRoute> {
  const wantsHelp = argv.some((arg) => HELP_FLAGS.has(arg));
  const walked = wantsHelp ? argv : hoistGlobalFlags(argv);
  const path = await walkCommandPath(root, walked, GLOBAL_FLAG_ARGS);
  const chainFlag = wantsHelp ? null : valueFlagInChain(walked, path.argsStart);
  if (chainFlag !== null) {
    return { kind: "unknown-command", error: flagInsideCommand(chainFlag) };
  }
  const valueFlag =
    path.unknownIndex === null ? null : flagTakingValueAt(walked, path.unknownIndex - 1);
  if (valueFlag !== null && !wantsHelp) {
    return { kind: "unknown-command", error: flagInsideCommand(valueFlag) };
  }
  const unknown = valueFlag === null ? path.unknownToken : null;
  if (unknown !== null) {
    const successor = path.command === root ? REMOVED_COMMANDS.get(unknown) : undefined;
    const rootMeta = await resolveCitty(root.meta);
    const error = await unknownCommandError({
      token: unknown,
      parents: rootMeta?.name === undefined ? path.segments : path.segments.slice(1),
      siblings: (await resolveCitty(path.command.subCommands)) ?? {},
      successor: successor ?? null,
    });
    return { kind: "unknown-command", error };
  }
  const { command, parent, segments } = path;
  if (!wantsHelp) {
    const subCommands = command === root ? undefined : await resolveCitty(command.subCommands);
    if (subCommands === undefined) {
      return { kind: "run" };
    }
    const commandPath = segments.slice(1);
    const error = commandGroupError(commandPath.join(" "), Object.keys(subCommands));
    return { kind: "group", error, commandPath };
  }
  return { kind: "help", command, parent, breadcrumb: breadcrumbOf(segments) };
}

export function commandGroupError(named: string, commands: readonly string[]): CodedConfigError {
  return new CodedConfigError(
    "usage.missing-argument",
    `${named} is a command group; name one of its commands: ${commands.join(", ")}`,
  );
}

interface UnknownCommand {
  token: string;
  // The names of the commands walked to reach the token, below the root.
  parents: readonly string[];
  siblings: SubCommandsDef;
  // The hint that names a removed command's successor, or null for a command never shipped.
  successor: string | null;
}

interface SubCommandNames {
  key: string;
  spellings: readonly string[];
}

// A removed command's successor hint is the suggestion, so no nearest name is offered beside it.
export async function unknownCommandError(unknown: UnknownCommand): Promise<CodedConfigError> {
  const { token, parents, successor } = unknown;
  const siblings = await visibleSubCommands(unknown.siblings);
  const path = [...parents, token].join(" ");
  const suggested = successor === null ? suggestSubCommand(token, siblings) : null;
  const lines = [
    successor === null ? `unknown command: ${path}` : `unknown command: ${path} (${successor})`,
    suggested === null ? null : didYouMean([CLI_NAME, ...parents, suggested].join(" ")),
    whereToLook(parents, siblings),
  ];
  return new CodedConfigError(
    "usage.unknown-command",
    lines.filter((line) => line !== null).join("\n"),
  );
}

// The root has too many commands to list in an error, and its help sorts them by task.
function whereToLook(
  parents: readonly string[],
  siblings: readonly SubCommandNames[],
): string | null {
  if (parents.length === 0) {
    return `Run ${CLI_NAME} --help to see the commands`;
  }
  if (siblings.length === 0) {
    return null;
  }
  return `Available: ${siblings.map((sibling) => sibling.key).join(", ")}`;
}

// Spelled by registry key and alias, never `meta.name`: the key is what resolves a command.
async function visibleSubCommands(subCommands: SubCommandsDef): Promise<SubCommandNames[]> {
  const visible: SubCommandNames[] = [];
  for (const [key, loader] of Object.entries(subCommands)) {
    const command = await resolveCitty(loader);
    if (command === undefined) {
      continue;
    }
    const meta = await resolveCitty(command.meta);
    if (meta?.hidden !== true) {
      visible.push({ key, spellings: [key, ...toAliasArray(meta?.alias)] });
    }
  }
  return visible;
}

function suggestSubCommand(token: string, siblings: readonly SubCommandNames[]): string | null {
  const synonym = synonymAmong(token, siblings);
  if (synonym !== null) {
    return synonym;
  }
  return closestName(
    token,
    siblings.map((sibling) => sibling.spellings),
  );
}

function synonymAmong(token: string, siblings: readonly SubCommandNames[]): string | null {
  const verbs = VERB_SYNONYMS.get(token.toLowerCase());
  if (verbs === undefined) {
    return null;
  }
  return verbs.find((verb) => siblings.some((sibling) => sibling.spellings.includes(verb))) ?? null;
}

// The token at `index` when it is a flag that may take the token after it as a value, else null.
// A flag that already holds a value, such as `--format=json` or `-pprod`, or a global flag that
// takes none, such as `--json`, may not. A token ending in `=`, such as `--api-key=` or `-p=`, or a
// negated `--no-api-key` may: the next token can be the value meant for it.
function flagTakingValueAt(argv: readonly string[], index: number): string | null {
  const token = argv[index];
  if (token === undefined || !isFlagToken(token)) {
    return null;
  }
  if (HELP_FLAGS.has(token)) {
    return flagTakingValueAt(argv, index - 1);
  }
  const { flag, inlineValue } = parseFlagToken(token, GLOBAL_FLAG_SPELLINGS);
  const holdsValue = inlineValue !== null && !token.endsWith("=");
  const takesNone = flag !== null && flag.takes === "nothing";
  return holdsValue || takesNone ? null : token;
}

// The first global flag before `end`, the tokens that name the command, that takes the word after it
// as its value.
function valueFlagInChain(argv: readonly string[], end: number): string | null {
  for (const item of readArgv(argv.slice(0, end), GLOBAL_FLAG_SPELLINGS)) {
    if (item.kind === "flag" && item.consumesNext) {
      return item.name;
    }
  }
  return null;
}

// A flag inside the verb chain took the next word as its value, which may be a secret, such as an
// API key, so the refusal names the flag and never the word.
function flagInsideCommand(token: string): CodedConfigError {
  const { name, flag } = parseFlagToken(token, GLOBAL_FLAG_SPELLINGS);
  if (flag === null) {
    return new CodedConfigError("usage.unknown-flag", `unknown flag: ${name}`);
  }
  return new CodedConfigError(
    "usage.invalid-value",
    `${name} goes before or after the command, never inside it`,
  );
}

// Whether the output flags before any `--` ask for JSON, which help and the unknown-command error
// answer in. Both answer before a command validates its flags, so a conflicting or invalid
// `--format` does not cancel `--json`, and with neither flag both stay text, also on a pipe. citty
// keeps the positionals on the key `_` and so throws on a flag named `_`: an argv it cannot parse
// has asked for nothing.
export function asksForJson(rawArgs: readonly string[]): boolean {
  try {
    const parsed = parseArgs([...rawArgs], formatFlags);
    return parsed["json"] === true || parsed["format"] === "json";
  } catch {
    return false;
  }
}
