import type { ZodType } from "zod";

import { ConfigError, errorMessage, ValidationError } from "./errors";

export const JSON_CONTENT_TYPE = "application/json";

const BYTE_ORDER_MARK = "\uFEFF";

// A request body that is JSON text already, sent as it stands.
export class JsonText {
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }
}

export interface ParseJsonOptions {
  source?: string;
}

export type ParseJsonResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: ConfigError | ValidationError };

export function parseJson<T>(input: string, schema: ZodType<T>, opts: ParseJsonOptions = {}): T {
  const result = parseJsonResult(input, schema, opts);
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}

export function parseJsonResult<T>(
  input: string,
  schema: ZodType<T>,
  opts: ParseJsonOptions = {},
): ParseJsonResult<T> {
  const sourcePrefix = opts.source === undefined ? "" : `${opts.source}: `;
  let raw: unknown;
  try {
    raw = JSON.parse(withoutByteOrderMark(input));
  } catch (error) {
    return {
      ok: false,
      error: new ConfigError(`${sourcePrefix}invalid JSON: ${errorMessage(error)}`),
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

// Metabase labels every non-string body `application/json` but only JSON-encodes collections: a
// number or boolean streams as its literal (valid JSON), a keyword as its bare name (not). A
// `text/plain` body is a string whatever it looks like ("123" stays "123"). So the header decides
// text vs JSON, and a JSON body that fails to parse is wrapped as a JSON string literal so the
// schema still validates the shape.
export function parseJsonOrPlain<T>(
  text: string,
  contentType: string | null,
  schema: ZodType<T>,
  opts: ParseJsonOptions = {},
): T {
  if (!isJsonContentType(contentType)) {
    return parseJson(JSON.stringify(text), schema, opts);
  }
  const attempt = parseJsonResult(text, schema, opts);
  if (attempt.ok) {
    return attempt.value;
  }
  if (attempt.error instanceof ValidationError) {
    throw attempt.error;
  }
  return parseJson(JSON.stringify(text), schema, opts);
}

// Windows text tooling — PowerShell's `Out-File` and `>`, Notepad — prefixes UTF-8 output with a
// byte order mark, which JSON.parse rejects. Only the leading mark is an encoding signature; a
// second one is content, and so is one anywhere else in the text.
function withoutByteOrderMark(input: string): string {
  return input.startsWith(BYTE_ORDER_MARK) ? input.slice(BYTE_ORDER_MARK.length) : input;
}

function isJsonContentType(contentType: string | null): boolean {
  return contentType !== null && contentType.includes(JSON_CONTENT_TYPE);
}
