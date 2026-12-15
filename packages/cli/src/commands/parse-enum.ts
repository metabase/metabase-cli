import { ConfigError } from "@metabase/client/errors";

import type { ChoicesMarker } from "../runtime/citty";

// The value must be one of the choices declared beside the flag or positional, the values that
// completion offers.
export function parseEnumFlag<T extends string>(
  value: string,
  arg: ChoicesMarker<T>,
  name: string,
): T {
  const choice = arg.choices.find((candidate) => candidate === value);
  if (choice !== undefined) {
    return choice;
  }
  throw new ConfigError(`invalid ${name}: "${value}" (expected one of: ${arg.choices.join(", ")})`);
}

// An empty value is what a shell hands over for an unset variable, and reads as a flag not given.
export function parseOptionalEnumFlag<T extends string>(
  value: string | undefined,
  arg: ChoicesMarker<T>,
  flagName: string,
): T | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }
  return parseEnumFlag(value, arg, `${flagName} value`);
}
