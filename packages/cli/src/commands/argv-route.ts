import { parseArgs } from "citty";
import type { CommandDef } from "citty";

import { ConfigError } from "@metabase/client/errors";

import { breadcrumbOf, HELP_FLAGS, walkCommandPath } from "../output/help";
import { isFlagToken } from "../runtime/citty";

import { formatFlags } from "./flags";
import { GLOBAL_FLAG_ARGS, hoistGlobalFlags } from "./global-flags";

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
// `mb test --id transform-test:7 get --help` or a misspelled `--apikey <key>`, so under help it is
// never echoed: help names the command reached so far. A help flag takes no value, unless it
// follows a flag that may take it as one. citty's help resolver reads none of these rules, so the
// help printed is that of the command the walk reached.
export async function routeArgv(root: CommandDef, argv: readonly string[]): Promise<ArgvRoute> {
  const wantsHelp = argv.some((arg) => HELP_FLAGS.has(arg));
  const walked = wantsHelp ? argv : hoistGlobalFlags(argv);
  const path = await walkCommandPath(root, walked, wantsHelp ? GLOBAL_FLAG_ARGS : {});
  const afterFlag = isValueSlot(walked, path.argsStart - 1);
  const unknown = wantsHelp && afterFlag ? null : path.unknownToken;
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

// Whether the token at `index` is a flag that may take the token after it as a value.
function isValueSlot(argv: readonly string[], index: number): boolean {
  const token = argv[index];
  if (token === undefined || !isFlagToken(token)) {
    return false;
  }
  return !HELP_FLAGS.has(token) || isValueSlot(argv, index - 1);
}

// Whether the output flags before any `--` ask for JSON, which help and the unknown-command error
// answer in. Both answer before a command validates its flags, so a conflicting or invalid
// `--format` does not cancel `--json`, and with neither flag both stay text, also on a pipe.
export function asksForJson(rawArgs: readonly string[]): boolean {
  const parsed = parseArgs([...rawArgs], formatFlags);
  return parsed["json"] === true || parsed["format"] === "json";
}
