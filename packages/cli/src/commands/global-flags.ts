import type { ArgsDef } from "citty";

import { ARGUMENT_SEPARATOR, flagSpellings, readArgv } from "../runtime/citty";

import { connectionFlags, listFlags, outputFlags, profileFlag } from "./flags";

export const GLOBAL_FLAG_ARGS: ArgsDef = {
  ...outputFlags,
  ...listFlags,
  ...profileFlag,
  ...connectionFlags,
};

export const GLOBAL_FLAG_SPELLINGS = flagSpellings(GLOBAL_FLAG_ARGS);

// `--profile`/`--url`/`--apiKey` (and the other common flags) are per-leaf citty args, not
// true globals. Placed before the verb chain, the flag's value reads as a subcommand name,
// and the run fails with a misleading "unknown command: <value>". Hoisting the leading run of
// recognized global flags to the tail — after the verb chain, before any `--` — lets them parse
// at the resolved leaf, so `mb --profile staging card list` behaves like
// `mb card list --profile staging`.
export function hoistGlobalFlags(rawArgs: readonly string[]): string[] {
  const end = leadingGlobalFlagsEnd(rawArgs);
  if (end === 0) {
    return [...rawArgs];
  }
  const leading = rawArgs.slice(0, end);
  const rest = rawArgs.slice(end);
  const separator = rest.indexOf(ARGUMENT_SEPARATOR);
  if (separator === -1) {
    return [...rest, ...leading];
  }
  return [...rest.slice(0, separator), ...leading, ...rest.slice(separator)];
}

function leadingGlobalFlagsEnd(rawArgs: readonly string[]): number {
  let end = 0;
  for (const item of readArgv(rawArgs, GLOBAL_FLAG_SPELLINGS)) {
    if (item.kind !== "flag" || item.flag === null) {
      return end;
    }
    end = item.end;
  }
  return end;
}
