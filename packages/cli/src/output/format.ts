import { ConfigError } from "@metabase/client/errors";
import { CodedConfigError } from "../runtime/coded-config-error";
import type { Format } from "./types";

export const FORMAT_VALUES = ["auto", "json", "text"] as const;

interface FormatInputs {
  json: boolean | undefined;
  format: string | undefined;
  isTty: boolean;
}

export function resolveFormat({ json, format, isTty }: FormatInputs): Format {
  const explicit = format === undefined ? null : explicitFormat(format);
  if (json && explicit !== null && explicit !== "json") {
    throw new CodedConfigError(
      "usage.conflicting-flags",
      `--json conflicts with --format ${explicit}`,
    );
  }
  if (json) {
    return "json";
  }
  if (explicit !== null) {
    return explicit;
  }
  return isTty ? "text" : "json";
}

// `auto` leaves the choice to whether stdout is a terminal, so it names no format.
function explicitFormat(value: string): Format | null {
  const format = FORMAT_VALUES.find((candidate) => candidate === value);
  if (format === undefined) {
    throw new ConfigError(
      `invalid --format value: "${value}" (expected: ${FORMAT_VALUES.join(", ")})`,
    );
  }
  return format === "auto" ? null : format;
}
