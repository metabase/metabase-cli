import type {
  ArgDef,
  ArgsDef,
  CommandDef,
  CommandMeta,
  PositionalArgDef,
  Resolvable,
  StringArgDef,
  SubCommandsDef,
} from "citty";

type CittyValue = CommandMeta | ArgsDef | SubCommandsDef | CommandDef | string;

export async function resolveCitty<T extends CittyValue>(
  value: Resolvable<T> | undefined,
): Promise<T | undefined> {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value === "function") {
    return value();
  }
  return value;
}

export function toAliasArray(alias: string | string[] | undefined): string[] {
  if (alias === undefined) {
    return [];
  }
  return Array.isArray(alias) ? alias : [alias];
}

export const ARGUMENT_SEPARATOR = "--";
export const LONG_PREFIX = "--";
const NEGATION_WORD = "no-";
export const NEGATION_PREFIX = `${LONG_PREFIX}${NEGATION_WORD}`;
const INLINE_VALUE = "=";
export const SHORT_PREFIX = "-";
const SHORT_ALIAS_LENGTH = 1;
const SHORT_FLAG_LENGTH = 2;
const WORD_SEPARATORS: ReadonlySet<string> = new Set(["-", "_", "/", "."]);
// No flag name starts with a digit, so a token like `-5` or `-0.5` can only be a value.
const NEGATIVE_NUMBER = /^-\.?\d/;
const DIGIT = /\d/;

// A "list" is one comma-separated value; a "repeated" flag takes a value each time it is given.
type FlagTakes = "nothing" | "value" | "list" | "repeated";

export interface ResolvedFlag {
  key: string;
  negated: boolean;
  takes: FlagTakes;
}

// Every token citty binds to a declared flag. citty hands node's parser the flag's name, that
// name's camel- and kebab-case forms and each alias as written (a one-letter alias also as `-x`),
// and strips `--no-<any of those>` itself to set the flag false. No other spelling binds:
// `--MAX-BYTES` parses as an unknown flag and is dropped.
export type FlagSpellings = ReadonlyMap<string, ResolvedFlag>;

export function flagSpellings(argsDef: ArgsDef): FlagSpellings {
  const spellings = new Map<string, ResolvedFlag>();
  for (const [key, def] of Object.entries(argsDef)) {
    if (def.type === "positional") {
      continue;
    }
    const takes = flagTakes(def);
    const aliases = "alias" in def ? toAliasArray(def.alias) : [];
    const words = splitWords(key);
    for (const name of new Set([key, camelCase(words), kebabCase(words), ...aliases])) {
      spellings.set(`${LONG_PREFIX}${name}`, { key, negated: false, takes });
      spellings.set(`${NEGATION_PREFIX}${name}`, { key, negated: true, takes });
    }
    for (const letter of aliases.filter(isShortAlias)) {
      spellings.set(`${SHORT_PREFIX}${letter}`, { key, negated: false, takes });
    }
  }
  return spellings;
}

// citty ignores keys it does not know, so a string flag whose value is a comma-separated list
// carries this marker beside its type for the argv check to read.
export interface ListMarker {
  list: true;
}

// Likewise for a string flag that takes a value each time it is given.
export interface RepeatMarker {
  repeat: true;
}

// Likewise a flag or positional that takes one of a closed set of values can carry the set, which
// completion offers; a flag checked against a set it does not carry offers no values.
export interface ChoicesMarker<T extends string = string> {
  choices: readonly T[];
}

interface StringFlagDef extends StringArgDef {
  type: "string";
}

interface PositionalDef extends PositionalArgDef {
  type: "positional";
}

// citty's arg type does not declare the marker, and a generic args object skips excess-property
// checks, so a mistyped key would compile and silently offer no values. This is the one place the
// marker is written. citty checks no value against the choices, so the command must check its
// value itself.
export function choiceArg<const D extends StringFlagDef | PositionalDef, const T extends string>(
  def: D,
  choices: readonly T[],
): D & ChoicesMarker<T> {
  return { ...def, choices };
}

export function readChoices(def: ArgDef): readonly string[] | null {
  if (!("choices" in def) || !isStringList(def.choices)) {
    return null;
  }
  return def.choices;
}

function isStringList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === "string");
}

// Likewise a flag or positional whose value is a path on the user's machine can carry this marker,
// and Tab on that value asks the shell for its own file-name completion.
interface PathMarker {
  path: true;
}

// The one place the path marker is written, for the same reason. It marks a path on the user's
// machine, never one on the server, such as a collection's.
export function pathArg<const D extends StringFlagDef | PositionalDef>(def: D): D & PathMarker {
  return { ...def, path: true };
}

export function takesPath(def: ArgDef): boolean {
  return "path" in def && def.path === true;
}

// Likewise a value-taking flag can carry a hint, which the argv check appends to the error for the
// flag given without its value.
interface HintMarker {
  missingValueHint: string;
}

// The one place the hint marker is written, for the same reason.
export function hintedArg<const D extends StringFlagDef>(def: D, hint: string): D & HintMarker {
  return { ...def, missingValueHint: hint };
}

export function missingValueHint(def: ArgDef): string | null {
  if (!("missingValueHint" in def) || typeof def.missingValueHint !== "string") {
    return null;
  }
  return def.missingValueHint;
}

export function flagTakes(def: ArgDef): FlagTakes {
  if (def.type === "string" && "list" in def && def.list === true) {
    return "list";
  }
  if (def.type === "string" && "repeat" in def && def.repeat === true) {
    return "repeated";
  }
  return def.type === "string" || def.type === "enum" ? "value" : "nothing";
}

export interface ParsedFlag {
  // The flag as typed, without the value attached to it.
  name: string;
  flag: ResolvedFlag | null;
  // The value written into the flag's own token, or null when the token carries none.
  inlineValue: string | null;
}

export function parseFlagToken(token: string, spellings: FlagSpellings): ParsedFlag {
  const equals = token.indexOf(INLINE_VALUE);
  const name = equals === -1 ? token : token.slice(0, equals);
  const inlineValue = equals === -1 ? null : readInlineValue(token, name);
  const flag = spellings.get(name);
  if (flag !== undefined) {
    // citty drops a `--no-x=…` token whole rather than negating `x`.
    return { name, flag: flag.negated && inlineValue !== null ? null : flag, inlineValue };
  }
  // `-mcard`: node's parser reads a one-letter value flag's value from the rest of the token.
  const short = name.slice(0, SHORT_FLAG_LENGTH);
  const shortFlag = name.startsWith(LONG_PREFIX) ? undefined : spellings.get(short);
  if (shortFlag !== undefined && shortFlag.takes !== "nothing") {
    return { name: short, flag: shortFlag, inlineValue: readInlineValue(token, short) };
  }
  return { name, flag: null, inlineValue };
}

// node's parser reads a long flag's value after the `=`, and a one-letter flag's value as the rest
// of its token, so `-m=card` binds "=card".
function readInlineValue(token: string, name: string): string {
  const start = name.startsWith(LONG_PREFIX) ? name.length + INLINE_VALUE.length : name.length;
  return token.slice(start);
}

export function isFlagToken(token: string): boolean {
  return token.startsWith(SHORT_PREFIX) && token !== SHORT_PREFIX && !NEGATIVE_NUMBER.test(token);
}

export function isNegativeNumber(token: string): boolean {
  return NEGATIVE_NUMBER.test(token);
}

export interface FlagItem extends ParsedFlag {
  kind: "flag";
  index: number;
  // Whether citty binds the next token as this flag's value, whatever that token is.
  consumesNext: boolean;
  value: string | null;
  end: number;
}

interface PositionalItem {
  kind: "positional";
  index: number;
  token: string;
}

interface SeparatorItem {
  kind: "separator";
  index: number;
}

export type ArgvItem = FlagItem | PositionalItem | SeparatorItem;

// Reads tokens the way citty will: a value-taking flag swallows the next token whatever it is, and
// everything after `--` is positional.
export function* readArgv(
  rawArgs: readonly string[],
  spellings: FlagSpellings,
  start = 0,
): Generator<ArgvItem> {
  let index = start;
  while (index < rawArgs.length) {
    const token = rawArgs[index];
    if (token === undefined) {
      return;
    }
    if (token === ARGUMENT_SEPARATOR) {
      yield { kind: "separator", index };
      for (const [offset, rest] of rawArgs.slice(index + 1).entries()) {
        yield { kind: "positional", index: index + 1 + offset, token: rest };
      }
      return;
    }
    if (!isFlagToken(token)) {
      yield { kind: "positional", index, token };
      index += 1;
      continue;
    }
    const item = readFlag(rawArgs, index, parseFlagToken(token, spellings));
    yield item;
    index = item.end;
  }
}

// Where citty looks for a group's subcommand: the first positional from `start`, past each flag and
// the value it takes. Past `--` there is none.
export function skipFlags(rawArgs: readonly string[], start: number, argsDef: ArgsDef): number {
  for (const item of readArgv(rawArgs, flagSpellings(argsDef), start)) {
    if (item.kind === "positional") {
      return item.index;
    }
    if (item.kind === "separator") {
      return rawArgs.length;
    }
  }
  return rawArgs.length;
}

// Where a leading run of declared flags, with the values they take, ends: at the first positional,
// `--` or flag not declared.
export function leadingFlagsEnd(rawArgs: readonly string[], spellings: FlagSpellings): number {
  let end = 0;
  for (const item of readArgv(rawArgs, spellings)) {
    if (item.kind !== "flag" || item.flag === null) {
      return end;
    }
    end = item.end;
  }
  return end;
}

function readFlag(rawArgs: readonly string[], index: number, parsed: ParsedFlag): FlagItem {
  const { flag } = parsed;
  const consumesNext =
    flag !== null && flag.takes !== "nothing" && !flag.negated && parsed.inlineValue === null;
  const next = consumesNext ? rawArgs[index + 1] : undefined;
  const end = next === undefined ? index + 1 : index + 2;
  const value = consumesNext ? (next ?? null) : parsed.inlineValue;
  return { kind: "flag", index, ...parsed, consumesNext, value, end };
}

// scule's word split, which citty applies to a flag name: at a separator, at a lower-to-upper step,
// and before the last capital of a capital run; a digit is neither case.
function splitWords(name: string): string[] {
  const words: string[] = [];
  let word = "";
  let previousUpper: boolean | null = null;
  for (const char of name) {
    if (WORD_SEPARATORS.has(char)) {
      words.push(word);
      word = "";
      previousUpper = null;
      continue;
    }
    const upper = DIGIT.test(char) ? null : char !== char.toLowerCase();
    if (previousUpper === false && upper === true) {
      words.push(word);
      word = char;
    } else if (previousUpper === true && upper === false && word.length > 1) {
      words.push(word.slice(0, -1));
      word = `${word.slice(-1)}${char}`;
    } else {
      word += char;
    }
    previousUpper = upper;
  }
  words.push(word);
  return words;
}

function camelCase(words: readonly string[]): string {
  const pascal = words.map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`).join("");
  return `${pascal.charAt(0).toLowerCase()}${pascal.slice(1)}`;
}

function kebabCase(words: readonly string[]): string {
  return words.map((word) => word.toLowerCase()).join("-");
}

// The spelling a reader is shown for a flag key: `maxBytes` → `max-bytes`, one of those citty binds.
export function kebabFlagName(key: string): string {
  return kebabCase(splitWords(key));
}

// The name that sets a boolean flag false, without its dashes.
export function negatedFlagName(key: string): string {
  return `${NEGATION_WORD}${kebabFlagName(key)}`;
}

// A one-letter alias also binds as `-x`.
export function isShortAlias(alias: string): boolean {
  return alias.length === SHORT_ALIAS_LENGTH;
}
