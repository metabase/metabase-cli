import { parse, stringify, YAMLParseError } from "yaml";
import type { ZodType } from "zod";

import { ConfigError, errorMessage, ValidationError } from "@metabase/client/errors";

interface ParseYamlOptions {
  source?: string;
}

// The parser quotes the source line in an error's message and in a warning, and that line can hold a
// password: an error names only the parser's code and where it is, and warnings are off.
const LOG_ERRORS_ONLY = "error";

function yamlErrorText(error: unknown): string {
  if (!(error instanceof YAMLParseError)) {
    return errorMessage(error);
  }
  const start = error.linePos?.[0];
  return start === undefined
    ? error.code
    : `${error.code} at line ${start.line}, column ${start.col}`;
}

type ParseYamlResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ConfigError | ValidationError };

export function parseYaml<T>(input: string, schema: ZodType<T>, opts: ParseYamlOptions = {}): T {
  const result = parseYamlResult(input, schema, opts);
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}

export function parseYamlResult<T>(
  input: string,
  schema: ZodType<T>,
  opts: ParseYamlOptions = {},
): ParseYamlResult<T> {
  const sourcePrefix = opts.source ? `${opts.source}: ` : "";
  let raw: unknown;
  try {
    raw = parse(input, { logLevel: LOG_ERRORS_ONLY });
  } catch (error) {
    return {
      ok: false,
      error: new ConfigError(`${sourcePrefix}invalid YAML: ${yamlErrorText(error)}`),
    };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: new ValidationError(`${sourcePrefix}value did not match expected schema`, {
        source: opts.source ?? "<input>",
        zodIssues: parsed.error.issues,
      }),
    };
  }
  return { ok: true, value: parsed.data };
}

// SnakeYAML, which Metabase reads serialized content with, ends a line at these characters; this
// parser does not, so a comment they end would hide the rest of its line from this parser alone.
const YAML_1_1_LINE_BREAKS = /[\u0085\u2028\u2029]/;

// Parses a serialized Metabase file, `<<` merge keys included. A file whose lines this parser and
// Metabase's would split differently is refused rather than guessed at.
export function parseMetabaseYaml(input: string, source: string): unknown {
  if (YAML_1_1_LINE_BREAKS.test(input)) {
    throw new ValidationError(
      `${source}: holds U+0085, U+2028 or U+2029, which Metabase reads as a line break and this check does not; remove the character`,
      { source, zodIssues: [] },
    );
  }
  try {
    return parse(input, { merge: true, logLevel: LOG_ERRORS_ONLY });
  } catch (error) {
    throw new ValidationError(`${source}: invalid YAML: ${yamlErrorText(error)}`, {
      source,
      zodIssues: [],
    });
  }
}

export function stringifyYaml(value: unknown): string {
  return stringify(value, { lineWidth: 0 });
}
