import type { CommandDef } from "citty";

import { ConfigError } from "@metabase/client/errors";

import { findUnknownCommand, resolveLeafArgv } from "../output/help";
import { assertArgv, assertRequiredArguments, separatePositionals } from "./argv";
import { hoistGlobalFlags } from "./global-flags";

export const HELP_FLAGS: ReadonlySet<string> = new Set(["--help", "-h"]);
export const JSON_HELP_FLAG = "--json";
const VERSION_FLAGS: ReadonlySet<string> = new Set(["--version", "-v"]);

export async function normalizeArgv(root: CommandDef, argv: readonly string[]): Promise<string[]> {
  const hoisted = hoistGlobalFlags(argv);
  const leaf = await resolveLeafArgv(root, hoisted);
  if (leaf === null) {
    return hoisted;
  }
  const leafArgs = separatePositionals(hoisted.slice(leaf.argsStart), leaf.argsDef);
  return [...hoisted.slice(0, leaf.argsStart), ...leafArgs];
}

/**
 * Refuses a command line as the CLI refuses it before the command runs, and runs nothing. What a
 * command checks for itself, such as a flag's value, is not checked.
 */
export async function assertCommandLine(root: CommandDef, argv: readonly string[]): Promise<void> {
  const rawArgs = await normalizeArgv(root, argv);
  const unknown = await findUnknownCommand(root, rawArgs);
  if (unknown !== null) {
    throw new ConfigError(`unknown command: ${unknown}`);
  }
  const leaf = await resolveLeafArgv(root, rawArgs);
  if (leaf === null) {
    assertGroupAnswers(rawArgs);
    return;
  }
  const leafArgs = rawArgs.slice(leaf.argsStart);
  if (!leafArgs.some((arg) => HELP_FLAGS.has(arg))) {
    assertRequiredArguments(leafArgs, leaf.argsDef);
  }
  assertArgv(leafArgs, leaf.argsDef);
}

// A group with no default command runs nothing: it answers a request for help, and the root also
// answers an empty line and a lone request for its version. Anything else exits 1.
function assertGroupAnswers(rawArgs: readonly string[]): void {
  const asksForHelp = rawArgs.some((arg) => HELP_FLAGS.has(arg));
  const asksRootOnly = rawArgs.length <= 1 && rawArgs.every((arg) => VERSION_FLAGS.has(arg));
  if (!asksForHelp && !asksRootOnly) {
    throw new ConfigError(
      "a command group runs nothing; name one of its commands, or ask it for --help",
    );
  }
}
