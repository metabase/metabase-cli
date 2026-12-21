import type { ArgsDef } from "citty";

import { closestName, didYouMean } from "../core/did-you-mean";
import {
  ARGUMENT_SEPARATOR,
  type FlagItem,
  type FlagSpellings,
  type ResolvedFlag,
  LONG_PREFIX,
  NEGATION_PREFIX,
  flagSpellings,
  isFlagToken,
  isNegativeNumber,
  kebabFlagName,
  missingValueHint,
  parseFlagToken,
  readArgv,
} from "../runtime/citty";
import { CodedConfigError } from "../runtime/coded-config-error";
import { LIST_SEPARATOR } from "../runtime/csv";

const VERSION_FLAG = "--version";
export const BUILTIN_FLAGS: ReadonlyArray<string> = ["--help", "-h", VERSION_FLAG, "-v"];
const SHELL_SAFE_WORD = /^[\w.,:/@%+=-]+$/;

function commandSpellings(argsDef: ArgsDef): FlagSpellings {
  const builtins = BUILTIN_FLAGS.map((flag): [string, ResolvedFlag] => [
    flag,
    { key: flag, negated: false, takes: "nothing" },
  ]);
  return new Map([...builtins, ...flagSpellings(argsDef)]);
}

// Node's parser reads `-5` as a flag named "5", which leaves `field remapping 1 2 -5` a positional
// short. Moving every positional behind `--`, flags first, keeps the order of both and makes citty
// bind the number as the value it is.
export function separatePositionals(rawArgs: readonly string[], argsDef: ArgsDef): string[] {
  const flagTokens: string[] = [];
  const positionals: string[] = [];
  for (const item of readArgv(rawArgs, commandSpellings(argsDef))) {
    if (item.kind === "flag") {
      flagTokens.push(...rawArgs.slice(item.index, item.end));
    } else if (item.kind === "positional") {
      positionals.push(item.token);
    }
  }
  if (!positionals.some(isNegativeNumber)) {
    return [...rawArgs];
  }
  return [...flagTokens, ARGUMENT_SEPARATOR, ...positionals];
}

interface SeparatedArgv {
  before: string[];
  // `null` when no `--` was typed.
  after: string[] | null;
}

// Split at the `--` citty reads as one, never at a `--` a flag takes as its value.
export function splitAtSeparator(rawArgs: readonly string[], argsDef: ArgsDef): SeparatedArgv {
  for (const item of readArgv(rawArgs, commandSpellings(argsDef))) {
    if (item.kind === "separator") {
      return { before: rawArgs.slice(0, item.index), after: rawArgs.slice(item.index + 1) };
    }
  }
  return { before: [...rawArgs], after: null };
}

// The declared flags the user typed, by key: citty fills a flag's default in whether or not it
// was typed.
export function givenFlagKeys(rawArgs: readonly string[], argsDef: ArgsDef): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const item of readArgv(rawArgs, flagSpellings(argsDef))) {
    if (item.kind === "flag" && item.flag !== null && !item.flag.negated) {
      keys.add(item.flag.key);
    }
  }
  return keys;
}

// citty keeps only the last value of a flag given more than once, so a repeatable flag's values,
// in the order given, are read from argv.
export function repeatedFlagValues(
  rawArgs: readonly string[],
  argsDef: ArgsDef,
  key: string,
): string[] {
  const values: string[] = [];
  for (const item of readArgv(rawArgs, flagSpellings(argsDef))) {
    if (item.kind === "flag" && item.flag?.key === key && item.value !== null) {
      values.push(item.value);
    }
  }
  return values;
}

// Refuses what citty would otherwise parse into something the user did not type: an undeclared
// flag or a spelling citty does not bind; `--no-` on a flag that takes a value, which citty turns
// into `false`; a value-taking flag whose value is missing, which citty fills with the next flag
// (`--text --remove` stores the note "--remove" and never removes) or with ""; a value-taking flag
// other than a repeatable one given twice, of which citty keeps only the last; and a positional
// beyond the declared ones, which citty drops.
export function assertArgv(rawArgs: readonly string[], argsDef: ArgsDef): void {
  const spellings = commandSpellings(argsDef);
  const valueFlags: ValueFlag[] = [];
  const positionals: string[] = [];
  for (const item of readArgv(rawArgs, spellings)) {
    if (item.kind === "positional") {
      positionals.push(item.token);
    } else if (item.kind === "flag") {
      const valueFlag = readValueFlag(item, spellings, argsDef);
      if (valueFlag !== null) {
        valueFlags.push(valueFlag);
      }
    }
  }
  assertEachGivenOnce(valueFlags);
  assertPositionalCount(positionals, argsDef);
}

interface ValueFlag {
  name: string;
  flag: ResolvedFlag;
  value: string;
}

function readValueFlag(
  item: FlagItem,
  spellings: FlagSpellings,
  argsDef: ArgsDef,
): ValueFlag | null {
  const { flag, name } = item;
  if (flag === null) {
    const declared = positionalEntries(argsDef);
    // Use the flag parser's spelling rules without adding positionals to the accepted flags.
    const matchesPositional = declared.some(
      ([arg]) => flagSpellings({ [arg]: { type: "string" } }).get(name)?.negated === false,
    );
    if (matchesPositional) {
      const usage = declared.map(([arg]) => `<${arg}>`).join(" ");
      throw new CodedConfigError(
        "usage.unknown-flag",
        `unknown flag: ${name} (this command takes ${usage})`,
      );
    }
    throw new CodedConfigError("usage.unknown-flag", unknownFlagMessage(name, spellings));
  }
  if (flag.takes === "nothing") {
    return null;
  }
  if (flag.negated) {
    const positive = `--${name.slice(NEGATION_PREFIX.length)}`;
    throw new CodedConfigError(
      "usage.invalid-value",
      `${name}: ${positive} takes a value, so it cannot be negated`,
    );
  }
  const def = argsDef[flag.key];
  const hint = def === undefined ? null : missingValueHint(def);
  return { name, flag, value: readFlagValue(item, spellings, hint) };
}

function unknownFlagMessage(name: string, spellings: FlagSpellings): string {
  const unknown = `unknown flag: ${name}`;
  const closest = closestFlag(name, spellings);
  return closest === null ? unknown : `${unknown}\n${didYouMean(closest)}`;
}

// A single-dash token is a run of one-letter aliases, so a name is offered only for a long flag.
// Names are compared without the leading `--`, which every long flag has and which would otherwise
// count as two letters that any two names share.
function closestFlag(name: string, spellings: FlagSpellings): string | null {
  if (!name.startsWith(LONG_PREFIX)) {
    return null;
  }
  const namesByKey = new Map<string, string[]>();
  for (const [spelling, flag] of spellings) {
    if (!isOfferedSpelling(spelling, flag)) {
      continue;
    }
    const bare = spelling.slice(LONG_PREFIX.length);
    const names = namesByKey.get(flag.key);
    if (names === undefined) {
      namesByKey.set(flag.key, [bare]);
    } else {
      names.push(bare);
    }
  }
  const typed = name.slice(LONG_PREFIX.length);
  const closest = closestName(typed, [...namesByKey.values()]);
  return closest === null ? null : `${LONG_PREFIX}${closest}`;
}

// Only a spelling a user would write: not a one-letter alias's `--p` (it is written `-p`), not a
// capitalised form (help prints `--max-bytes`, never `--maxBytes`), not `--no-` on a flag that
// takes a value, which is refused, and not the builtin `--version`, which prints the version only
// as `mb --version`: a command accepts it and runs.
function isOfferedSpelling(spelling: string, flag: ResolvedFlag): boolean {
  const bare = spelling.slice(LONG_PREFIX.length);
  const isLong = spelling.startsWith(LONG_PREFIX);
  const isOneLetter = bare.length === 1;
  const isCapitalised = bare !== bare.toLowerCase();
  const negatesAValue = flag.negated && flag.takes !== "nothing";
  const isVersion = flag.key === VERSION_FLAG;
  return isLong && !isOneLetter && !isCapitalised && !negatesAValue && !isVersion;
}

// citty refuses a missing required argument before a command runs, by printing the command's
// help (its JSON help under `--json`) and a bare message, so a mistyped flag standing where the
// positional belongs reads as a help request. Checked ahead of citty, it is the argv error it is.
export function assertRequiredArguments(rawArgs: readonly string[], argsDef: ArgsDef): void {
  const missing = missingPositional(rawArgs, argsDef) ?? missingFlag(rawArgs, argsDef);
  if (missing === null) {
    return;
  }
  assertArgv(rawArgs, argsDef);
  throw new CodedConfigError("usage.missing-argument", missing);
}

function missingPositional(rawArgs: readonly string[], argsDef: ArgsDef): string | null {
  const given = [...readArgv(rawArgs, commandSpellings(argsDef))].filter(
    (item) => item.kind === "positional",
  ).length;
  const declared = positionalEntries(argsDef);
  const missing = declared.slice(given).find(([, def]) => def.required === true);
  if (missing === undefined) {
    return null;
  }
  const usage = declared.map(([name]) => `<${name}>`).join(" ");
  return `missing argument: <${missing[0]}> (this command takes ${usage})`;
}

function missingFlag(rawArgs: readonly string[], argsDef: ArgsDef): string | null {
  const given = givenFlagKeys(rawArgs, argsDef);
  const missing = Object.entries(argsDef).find(
    ([key, def]) =>
      def.type !== "positional" &&
      def.required === true &&
      def.default === undefined &&
      !given.has(key),
  );
  return missing === undefined ? null : `missing flag: ${LONG_PREFIX}${kebabFlagName(missing[0])}`;
}

function positionalEntries(argsDef: ArgsDef) {
  return Object.entries(argsDef).filter(([, def]) => def.type === "positional");
}

function assertPositionalCount(positionals: readonly string[], argsDef: ArgsDef): void {
  const declared = positionalEntries(argsDef).map(([name]) => `<${name}>`);
  const extra = positionals[declared.length];
  if (extra === undefined) {
    return;
  }
  const detail =
    declared.length === 0
      ? "this command takes no positional arguments"
      : `this command takes ${declared.join(" ")}; quote an argument that contains spaces`;
  throw new CodedConfigError("usage.invalid-value", `unexpected argument: "${extra}" (${detail})`);
}

// Runs after every flag is read, so the joined spelling offered for a list flag holds only values
// that each passed the checks above.
function assertEachGivenOnce(valueFlags: readonly ValueFlag[]): void {
  const first = new Map<string, ValueFlag>();
  for (const repeat of valueFlags.filter((valueFlag) => valueFlag.flag.takes !== "repeated")) {
    const earlier = first.get(repeat.flag.key);
    if (earlier === undefined) {
      first.set(repeat.flag.key, repeat);
      continue;
    }
    const also = earlier.name === repeat.name ? "" : ` (also as ${earlier.name})`;
    const joined = joinedSpelling(repeat, valueFlags);
    throw new CodedConfigError(
      "usage.conflicting-flags",
      `${repeat.name} is given more than once${also}; pass it once${joined}`,
    );
  }
}

// Offered as `--<key>=<value>` so a pasted suggestion binds as written: a value starting with "-"
// in its own token reads as a flag, and node binds a one-letter alias's "=" into the value.
function joinedSpelling(repeat: ValueFlag, valueFlags: readonly ValueFlag[]): string {
  if (repeat.flag.takes !== "list") {
    return "";
  }
  const joined = valueFlags
    .filter((valueFlag) => valueFlag.flag.key === repeat.flag.key)
    .map((valueFlag) => valueFlag.value)
    .join(LIST_SEPARATOR);
  return `, as --${repeat.flag.key}=${quoteForShell(joined)}`;
}

// A POSIX shell passes a single-quoted word through untouched except for the quote itself, which
// has to close the quoting, sit escaped, and reopen it.
function quoteForShell(value: string): string {
  if (SHELL_SAFE_WORD.test(value)) {
    return value;
  }
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

function readFlagValue(item: FlagItem, spellings: FlagSpellings, hint: string | null): string {
  const { name, value, consumesNext } = item;
  if (value === null || (consumesNext && value === ARGUMENT_SEPARATOR)) {
    throw missingValue(`${name} needs a value`, hint);
  }
  if (consumesNext && readsAsFlag(value, spellings)) {
    throw missingValue(
      `${name} needs a value, but the flag ${parseFlagToken(value, spellings).name} follows it; write ${name}=<value> for a value that starts with "-"`,
      hint,
    );
  }
  return value;
}

function missingValue(message: string, hint: string | null): CodedConfigError {
  const withHint = hint === null ? message : `${message}; ${hint}`;
  return new CodedConfigError("usage.missing-argument", withHint);
}

// citty strips every `--no-…` token before parsing, so one is never a value: the flag takes the
// token after it instead. A declared flag in the value's place is taken as the value, though it
// was surely meant as the flag.
function readsAsFlag(value: string, spellings: FlagSpellings): boolean {
  if (!isFlagToken(value)) {
    return false;
  }
  return value.startsWith(NEGATION_PREFIX) || parseFlagToken(value, spellings).flag !== null;
}
