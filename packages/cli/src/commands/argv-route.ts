import { parseArgs } from "citty";
import type { CommandDef } from "citty";

import { ConfigError } from "@metabase/client/errors";

import { breadcrumbOf, HELP_FLAGS, walkCommandPath } from "../output/help";
import { isFlagToken, parseFlagToken } from "../runtime/citty";

import { formatFlags } from "./flags";
import { GLOBAL_FLAG_ARGS, GLOBAL_FLAG_SPELLINGS, hoistGlobalFlags } from "./global-flags";

// Top-level commands that a released CLI had and this one lacks, each with the hint that names
// its successor.
const REMOVED_COMMANDS: ReadonlyMap<string, string> = new Map([
  ["transform-test", "use mb test, such as mb test list --type transform"],
]);

interface HelpRoute {
  kind: "help";
  command: CommandDef;
  parent: CommandDef | undefined;
  breadcrumb: string;
}

interface UnknownCommandRoute {
  kind: "unknown-command";
  error: ConfigError;
}

interface RunRoute {
  kind: "run";
}

type ArgvRoute = HelpRoute | UnknownCommandRoute | RunRoute;

// What the entry does with the argv as typed, before citty reads it. Under help a global flag can
// sit anywhere in the verb chain, such as `mb card --format json --help`, so the walk skips global
// flags and their values at every command, with no hoisting to part a flag from its value. A token
// right after a flag may be a value the flag was meant to take, such as
// `mb test --id transform-test:7 get --help` or a misspelled `--apikey <key>`, so it is never
// echoed: help names the command reached so far, and a run names the flag. A help flag takes no
// value, unless it follows a flag that may take it as one. citty's help resolver reads none of
// these rules, so the help printed is that of the command the walk reached.
export async function routeArgv(root: CommandDef, argv: readonly string[]): Promise<ArgvRoute> {
  const wantsHelp = argv.some((arg) => HELP_FLAGS.has(arg));
  const walked = wantsHelp ? argv : hoistGlobalFlags(argv);
  const path = await walkCommandPath(root, walked, wantsHelp ? GLOBAL_FLAG_ARGS : {});
  const valueFlag =
    path.unknownIndex === null ? null : flagTakingValueAt(walked, path.unknownIndex - 1);
  if (valueFlag !== null && !wantsHelp) {
    return { kind: "unknown-command", error: flagInsideCommand(valueFlag) };
  }
  const unknown = valueFlag === null ? path.unknownToken : null;
  if (unknown !== null) {
    const successor = path.command === root ? REMOVED_COMMANDS.get(unknown) : undefined;
    const message = `unknown command: ${unknown}`;
    const error = new ConfigError(successor === undefined ? message : `${message} (${successor})`);
    return { kind: "unknown-command", error };
  }
  if (!wantsHelp) {
    return { kind: "run" };
  }
  const { command, parent, segments } = path;
  return { kind: "help", command, parent, breadcrumb: breadcrumbOf(segments) };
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

// A flag inside the verb chain took the next word as its value, which may be a secret, such as an
// API key, so the refusal names the flag and never the word.
function flagInsideCommand(token: string): ConfigError {
  const { name, flag } = parseFlagToken(token, GLOBAL_FLAG_SPELLINGS);
  if (flag === null) {
    return new ConfigError(`unknown flag: ${name}`);
  }
  return new ConfigError(`${name} goes before or after the command, never inside it`);
}

// Whether the output flags before any `--` ask for JSON, which help and the unknown-command error
// answer in. Both answer before a command validates its flags, so a conflicting or invalid
// `--format` does not cancel `--json`, and with neither flag both stay text, also on a pipe.
export function asksForJson(rawArgs: readonly string[]): boolean {
  const parsed = parseArgs([...rawArgs], formatFlags);
  return parsed["json"] === true || parsed["format"] === "json";
}
