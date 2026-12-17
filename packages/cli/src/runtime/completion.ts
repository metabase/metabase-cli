import { type Command, type Complete, RootCommand } from "@bomb.sh/tab";
import type { ArgDef, ArgsDef, CommandDef, CommandMeta, Resolvable, SubCommandsDef } from "citty";

import {
  type FlagSpellings,
  flagSpellings,
  flagTakes,
  isShortAlias,
  kebabFlagName,
  leadingFlagsEnd,
  LONG_PREFIX,
  negatedFlagName,
  parseFlagToken,
  readArgv,
  readChoices,
  resolveCitty,
  skipFlags,
  takesPath,
  toAliasArray,
} from "./citty";
import { findSubCommand } from "./command-help";

// Reads the candidates for a flag's value when Tab reaches that value, and only then.
export type ValueReader = () => Promise<readonly string[]>;

export interface CompletionSources {
  // The flags the entry hoists from ahead of the command path, so the root takes them.
  globalFlags: ArgsDef;
  // By the key of the flag whose value they read.
  flagValues: ReadonlyMap<string, ValueReader>;
}

// A completer holding only what this Tab needs, and the words to hand it.
interface CandidateCompletion {
  kind: "candidates";
  completer: RootCommand;
  words: readonly string[];
}

// Tab is on the value of an argument that takes a path, which the shell is asked to complete as a
// file name.
interface FileNameCompletion {
  kind: "fileNames";
}

export type PreparedCompletion = CandidateCompletion | FileNameCompletion;

// An empty last word asks for a new word. The completion format puts a candidate and its
// description on one line, so an empty description says there is none, and a longer one shows its
// first line.
const NEW_WORD = "";
const NO_DESCRIPTION = "";
const LINE_BREAK = "\n";
// The completer reads every word that starts with a dash as a flag.
const FLAG_MARK = "-";
// The completer names a command by its path, joined with spaces.
const PATH_JOINER = " ";
// A flag that takes free text still gets a handler, which is what tells the completer it takes a
// value; the handler offers nothing.
const NO_CANDIDATES: readonly string[] = [];
const NO_FLAGS: ArgsDef = {};

interface PathStep {
  name: string;
  description: string;
}

interface TypedWords {
  positionals: string[];
  // The key of a flag still waiting for its value, which the last word is.
  pendingFlag: string | null;
  afterSeparator: boolean;
}

// What the typed words reach: the command path, its subcommands when it has any, and the flags in
// force there, which are the global flags at the root.
interface Cursor extends TypedWords {
  path: PathStep[];
  children: SubCommandsDef | null;
  args: ArgsDef;
}

interface ReadValues {
  key: string;
  values: readonly string[];
}

type CandidateHandler = (complete: Complete) => void;

// Prepares the completion of the last of `words`. Loads the modules on the typed path and, for
// their descriptions, the subcommands the last word can still name. When the words stop at a group
// that declares a default subcommand, also loads that subcommand and registers its flags at the
// group, which runs it with the flags typed there. For a typed word that names no subcommand
// directly, such as an alias or a misspelling, also loads the group's subcommand modules in turn,
// to find one that declares the word as an alias. Reads a flag's values from `sources`
// only when the last word is that flag's value, alone or as `--flag=…`. When the last word is the
// value of a flag or positional that takes a path, asks for file names instead of candidates.
export async function prepareCompletion(
  root: CommandDef,
  words: readonly string[],
  sources: CompletionSources,
): Promise<PreparedCompletion> {
  const typed = words.slice(0, -1);
  const current = words.at(-1) ?? NEW_WORD;
  const completer = new RootCommand();
  // A flag belongs to the command that declares it, as citty binds it.
  completer.optionLookupMode = "local";
  const cursor = await locate(root, typed, sources.globalFlags);
  if (cursor === null) {
    return { kind: "candidates", completer, words: [current] };
  }
  const filled = valueArgument(cursor, current);
  if (filled !== null && takesPath(filled)) {
    return { kind: "fileNames" };
  }
  const path = cursor.path.map((step) => step.name);
  const command = registerPath(completer, cursor.path);
  if (cursor.children !== null && offersCommands(cursor, current)) {
    await registerChildren(completer, path, cursor.children, current);
  }
  if (!cursor.afterSeparator) {
    registerFlags(command, cursor.args, await readCursorValues(cursor, current, sources));
  }
  registerPositionals(command, cursor.args);
  // The completer knows only the spellings registered and reads any other flag as taking the next
  // word, so it gets only the canonical path, the positionals, and a flag still waiting for its
  // value, in its registered spelling. The last word goes as typed.
  const pending =
    cursor.pendingFlag === null ? [] : [`${LONG_PREFIX}${kebabFlagName(cursor.pendingFlag)}`];
  return {
    kind: "candidates",
    completer,
    words: [...path, ...cursor.positionals, ...pending, current],
  };
}

// `null` when a typed word names no subcommand, past which nothing completes.
async function locate(
  root: CommandDef,
  typed: readonly string[],
  globalFlags: ArgsDef,
): Promise<Cursor | null> {
  const globalSpellings = flagSpellings(globalFlags);
  const start = leadingFlagsEnd(typed, globalSpellings);
  const rootChildren = await childrenOf(root);
  if (start === typed.length) {
    const words = readTypedWords(typed, globalSpellings);
    return { path: [], children: rootChildren, args: globalFlags, ...words };
  }
  const path: PathStep[] = [];
  let command = root;
  let children = rootChildren;
  let index = start;
  while (children !== null) {
    const ownArgs = (await resolveCitty(command.args)) ?? {};
    const ownWords = typed.slice(index);
    index = skipFlags(typed, index, ownArgs);
    const word = typed[index];
    if (word === undefined) {
      // citty reads the word after any flag typed at a group as a subcommand's name, so no flag
      // here waits for a value.
      return {
        path,
        children,
        args: { ...ownArgs, ...(await defaultFlags(command, children)) },
        positionals: [],
        pendingFlag: null,
        afterSeparator: readTypedWords(ownWords, flagSpellings(ownArgs)).afterSeparator,
      };
    }
    const match = await findSubCommand(children, word);
    if (match === null) {
      return null;
    }
    const meta = await resolveCitty(match.command.meta);
    path.push({ name: match.name, description: summary(meta) });
    command = match.command;
    children = await childrenOf(command);
    index += 1;
  }
  const args = (await resolveCitty(command.args)) ?? {};
  return { path, children: null, args, ...readTypedWords(typed.slice(index), flagSpellings(args)) };
}

// The flags of the subcommand a group runs when the words name none. citty hands that subcommand
// every word typed after the group, so those flags can be typed there. A word that is no flag names
// a subcommand, so the positionals stay out.
async function defaultFlags(group: CommandDef, children: SubCommandsDef): Promise<ArgsDef> {
  const name = await resolveCitty(group.default);
  const match = name === undefined ? null : await findSubCommand(children, name);
  if (match === null) {
    return NO_FLAGS;
  }
  const args = (await resolveCitty(match.command.args)) ?? {};
  return Object.fromEntries(Object.entries(args).filter(([, def]) => def.type !== "positional"));
}

async function childrenOf(command: CommandDef): Promise<SubCommandsDef | null> {
  return (await resolveCitty(command.subCommands)) ?? null;
}

function readTypedWords(typed: readonly string[], spellings: FlagSpellings): TypedWords {
  const words: TypedWords = { positionals: [], pendingFlag: null, afterSeparator: false };
  for (const item of readArgv(typed, spellings)) {
    if (item.kind === "separator") {
      words.afterSeparator = true;
    } else if (item.kind === "positional") {
      words.positionals.push(item.token);
    } else if (item.flag !== null && item.consumesNext && item.value === null) {
      words.pendingFlag = item.flag.key;
    }
  }
  return words;
}

// The completer offers subcommands only for a word that is neither a flag nor a flag's value.
function offersCommands(cursor: Cursor, current: string): boolean {
  return cursor.pendingFlag === null && !current.startsWith(FLAG_MARK);
}

function registerPath(completer: RootCommand, path: readonly PathStep[]): Command {
  let command: Command = completer;
  for (const [index, step] of path.entries()) {
    const names = path.slice(0, index + 1).map((ancestor) => ancestor.name);
    command = completer.command(names.join(PATH_JOINER), step.description);
  }
  return command;
}

// Only a subcommand whose name starts with the word typed so far can be offered, so only those
// modules load for their descriptions.
async function registerChildren(
  completer: RootCommand,
  path: readonly string[],
  children: SubCommandsDef,
  current: string,
): Promise<void> {
  const offered = Object.entries(children).filter(([name]) => name.startsWith(current));
  const described = await Promise.all(
    offered.map(async ([name, child]) => ({ name, meta: await visibleMeta(child) })),
  );
  for (const { name, meta } of described) {
    if (meta !== null) {
      completer.command([...path, name].join(PATH_JOINER), summary(meta));
    }
  }
}

async function visibleMeta(child: Resolvable<CommandDef>): Promise<CommandMeta | null> {
  const command = await resolveCitty(child);
  const meta = command === undefined ? undefined : await resolveCitty(command.meta);
  return meta === undefined || meta.hidden === true ? null : meta;
}

// The flag whose value the last word is, after the flag or inside the last word as `--flag=…`.
// Past `--` every word is a positional.
function valueFlag(cursor: Cursor, current: string): string | null {
  if (cursor.afterSeparator) {
    return null;
  }
  return cursor.pendingFlag ?? inlineValueFlag(current, flagSpellings(cursor.args));
}

// The declaration of the argument whose value the last word is: that flag, or else the positional
// the word fills, in the order citty fills them. `null` when the word names a flag or a subcommand.
function valueArgument(cursor: Cursor, current: string): ArgDef | null {
  const flag = valueFlag(cursor, current);
  if (flag !== null) {
    return cursor.args[flag] ?? null;
  }
  const namesFlag = !cursor.afterSeparator && current.startsWith(FLAG_MARK);
  if (cursor.children !== null || namesFlag) {
    return null;
  }
  const positionals = Object.values(cursor.args).filter((def) => def.type === "positional");
  return positionals[cursor.positionals.length] ?? null;
}

// A value the completer completes after its flag, or inside the last word as `--flag=…`. Its
// reader runs only then, so a Tab anywhere else costs no read.
async function readCursorValues(
  cursor: Cursor,
  current: string,
  sources: CompletionSources,
): Promise<ReadValues | null> {
  const key = valueFlag(cursor, current);
  const reader = key === null ? undefined : sources.flagValues.get(key);
  if (key === null || reader === undefined) {
    return null;
  }
  return { key, values: await reader() };
}

function inlineValueFlag(current: string, spellings: FlagSpellings): string | null {
  if (!current.startsWith(FLAG_MARK)) {
    return null;
  }
  const { flag, inlineValue } = parseFlagToken(current, spellings);
  if (flag === null || flag.takes === "nothing" || inlineValue === null) {
    return null;
  }
  return flag.key;
}

// Each flag goes in under its kebab-case name and its one-letter alias, the spellings offered. A
// boolean flag that is on by default also goes in negated, as citty's usage lists it.
function registerFlags(command: Command, args: ArgsDef, read: ReadValues | null): void {
  for (const [key, def] of Object.entries(args)) {
    if (def.type === "positional") {
      continue;
    }
    const name = kebabFlagName(key);
    const description = summary(def);
    const letter = oneLetterAlias(def);
    if (flagTakes(def) !== "nothing") {
      command.option(name, description, offer(flagValues(key, def, read)), letter);
      continue;
    }
    command.option(name, description, letter);
    if (def.default === true) {
      command.option(negatedFlagName(key), description);
    }
  }
}

function flagValues(key: string, def: ArgDef, read: ReadValues | null): readonly string[] {
  const choices = readChoices(def);
  if (choices !== null) {
    return choices;
  }
  return read !== null && read.key === key ? read.values : NO_CANDIDATES;
}

function registerPositionals(command: Command, args: ArgsDef): void {
  for (const [key, def] of Object.entries(args)) {
    if (def.type !== "positional") {
      continue;
    }
    const choices = readChoices(def);
    command.argument(key, choices === null ? undefined : offer(choices));
  }
}

function offer(values: readonly string[]): CandidateHandler {
  return (complete) => {
    for (const value of values) {
      complete(value, NO_DESCRIPTION);
    }
  };
}

function oneLetterAlias(def: ArgDef): string | undefined {
  const aliases = "alias" in def ? toAliasArray(def.alias) : [];
  return aliases.find(isShortAlias);
}

function summary(described: CommandMeta | ArgDef | undefined): string {
  const description = described?.description;
  if (description === undefined) {
    return NO_DESCRIPTION;
  }
  const end = description.indexOf(LINE_BREAK);
  return end === -1 ? description : description.slice(0, end);
}
