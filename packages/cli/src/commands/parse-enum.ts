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
