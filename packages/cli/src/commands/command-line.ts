import type { CommandDef } from "citty";

import { ConfigError } from "@metabase/client/errors";

import { resolveLeafArgv } from "../output/help";
import { assertArgv, assertRequiredArguments, separatePositionals, splitAtSeparator } from "./argv";
import { routeArgv } from "./argv-route";
import { hoistGlobalFlags } from "./global-flags";

export const HELP_FLAGS: ReadonlySet<string> = new Set(["--help", "-h"]);
export const JSON_HELP_FLAG = "--json";
const VERSION_FLAGS: ReadonlySet<string> = new Set(["--version", "-v"]);

// The argv citty is handed. A command that reads the words after `--` itself takes a `--` in its
// argv for one the user typed, so its positionals stay where they were typed.
export async function normalizeArgv(root: CommandDef, argv: readonly string[]): Promise<string[]> {
  const hoisted = hoistGlobalFlags(argv);
  const leaf = await resolveLeafArgv(root, hoisted);
  if (leaf === null || leaf.readsWordsAfterSeparator) {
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
  const route = await routeArgv(root, argv);
  if (route.kind === "unknown-command") {
    throw route.error;
  }
  const rawArgs = await normalizeArgv(root, argv);
  const leaf = await resolveLeafArgv(root, rawArgs);
  if (leaf === null) {
    assertGroupAnswers(rawArgs);
    return;
  }
  const leafArgs = rawArgs.slice(leaf.argsStart);
  if (!leafArgs.some((arg) => HELP_FLAGS.has(arg))) {
    assertRequiredArguments(leafArgs, leaf.argsDef);
  }
  // A command that reads the words after `--` itself has only the words before it checked.
  const checkedArgs = leaf.readsWordsAfterSeparator
    ? splitAtSeparator(leafArgs, leaf.argsDef).before
    : leafArgs;
  assertArgv(checkedArgs, leaf.argsDef);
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
