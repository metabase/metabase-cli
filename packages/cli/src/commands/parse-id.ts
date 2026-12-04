import { ConfigError } from "@metabase/client/errors";

import { LIST_SEPARATOR } from "../runtime/csv";
import { parseInteger } from "./parse-integer";

// An id past the precision a number carries would reach the server rounded, naming another entity.
export function parseId(value: string, name = "id"): number {
  const id = parseInteger(value, { name, min: 1 });
  if (!Number.isSafeInteger(id)) {
    throw new ConfigError(`invalid ${name}: "${value}" (larger than ${Number.MAX_SAFE_INTEGER})`);
  }
  return id;
}

// Not `parseCsv`: an empty part (`""`, `1,,2`) is a shell expansion that resolved to nothing, and
// dropping it would read the typo as a narrower filter, or as none at all.
export function parseIdCsv(raw: string, name: string): number[] {
  return raw.split(LIST_SEPARATOR).map((part) => parseId(part, name));
}
