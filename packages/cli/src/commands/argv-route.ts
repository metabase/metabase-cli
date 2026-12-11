import { parseArgs } from "citty";
import type { CommandDef } from "citty";

import { breadcrumbOf, HELP_FLAGS, walkCommandPath } from "../output/help";
import { isFlagToken, parseFlagToken, resolveCitty } from "../runtime/citty";
import { CodedConfigError } from "../runtime/coded-config-error";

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
  error: CodedConfigError;
}

// A command group named without one of its commands, which citty answers with the group's help.
interface GroupRoute {
  kind: "group";
  error: CodedConfigError;
}

interface RunRoute {
  kind: "run";
}

type ArgvRoute = HelpRoute | UnknownCommandRoute | GroupRoute | RunRoute;

// What the entry does with the argv as typed, before citty reads it. Under help a global flag can
// sit anywhere in the verb chain, such as `mb card --format json --help`, so the walk skips global
// flags and their values at every command, with no hoisting to part a flag from its value. A token
// right after a flag may be a value the flag was meant to take, such as
// `mb test --id transform-test:7 get --help` or a misspelled `--apikey <key>`, so under help it is
// never echoed: help names the command reached so far. A help flag takes no value, unless it
// follows a flag that may take it as one. citty's help resolver reads none of these rules, so the
// help printed is that of the command the walk reached.
export async function routeArgv(root: CommandDef, argv: readonly string[]): Promise<ArgvRoute> {
  const wantsHelp = argv.some((arg) => HELP_FLAGS.has(arg));
  const walked = wantsHelp ? argv : hoistGlobalFlags(argv);
  const path = await walkCommandPath(root, walked, wantsHelp ? GLOBAL_FLAG_ARGS : {});
  const afterFlag = path.unknownIndex !== null && isValueSlot(walked, path.unknownIndex - 1);
  const unknown = wantsHelp && afterFlag ? null : path.unknownToken;
  if (unknown !== null) {
    const successor = path.command === root ? REMOVED_COMMANDS.get(unknown) : undefined;
    const message = `unknown command: ${unknown}`;
    const error = new CodedConfigError(
      "usage.unknown-command",
      successor === undefined ? message : `${message} (${successor})`,
    );
    return { kind: "unknown-command", error };
  }
  const { command, parent, segments } = path;
  if (!wantsHelp) {
    const subCommands = command === root ? undefined : await resolveCitty(command.subCommands);
    if (subCommands === undefined) {
      return { kind: "run" };
    }
    const named = segments.slice(1).join(" ");
    return { kind: "group", error: commandGroupError(named, Object.keys(subCommands)) };
  }
  return { kind: "help", command, parent, breadcrumb: breadcrumbOf(segments) };
}

export function commandGroupError(named: string, commands: readonly string[]): CodedConfigError {
  return new CodedConfigError(
    "usage.missing-argument",
    `${named} is a command group; name one of its commands: ${commands.join(", ")}`,
  );
}

// Whether the token at `index` is a flag that may take the token after it as a value. A flag that
// already holds a value, such as `--format=json` or `-pprod`, or a global flag that takes none,
// such as `--json`, may not. A token ending in `=`, such as `--api-key=` or `-p=`, or a negated
// `--no-api-key` may: the next token can be the value meant for it.
function isValueSlot(argv: readonly string[], index: number): boolean {
  const token = argv[index];
  if (token === undefined || !isFlagToken(token)) {
    return false;
  }
  if (HELP_FLAGS.has(token)) {
    return isValueSlot(argv, index - 1);
  }
  const { flag, inlineValue } = parseFlagToken(token, GLOBAL_FLAG_SPELLINGS);
  const holdsValue = inlineValue !== null && !token.endsWith("=");
  const takesNone = flag !== null && flag.takes === "nothing";
  return !holdsValue && !takesNone;
}

// Whether the output flags before any `--` ask for JSON, which help and the unknown-command error
// answer in. Both answer before a command validates its flags, so a conflicting or invalid
// `--format` does not cancel `--json`, and with neither flag both stay text, also on a pipe.
export function asksForJson(rawArgs: readonly string[]): boolean {
  const parsed = parseArgs([...rawArgs], formatFlags);
  return parsed["json"] === true || parsed["format"] === "json";
}
