const SECRET_HEADER_NAMES = new Set([
  "authorization",
  "x-api-key",
  "x-metabase-session",
  "cookie",
  "set-cookie",
  "proxy-authorization",
]);

const REDACTED = "[REDACTED]";

export interface RedactionContext {
  knownSecrets: ReadonlySet<string>;
}

export function redactHeaders(headers: Headers | Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  const entries = headers instanceof Headers ? headers.entries() : Object.entries(headers);
  for (const [key, value] of entries) {
    result[key] = SECRET_HEADER_NAMES.has(key.toLowerCase()) ? REDACTED : value;
  }
  return result;
}

export function redactBody(body: string, ctx: RedactionContext): string {
  let result = body;
  for (const secret of ctx.knownSecrets) {
    if (secret.length === 0) {
      continue;
    }
    result = redactSecret(result, secret);
  }
  return result;
}

const REGEXP_SPECIAL = /[\\^$.*+?()[\]{}|/-]/g;

function regExpLiteral(text: string): string {
  return text.replace(REGEXP_SPECIAL, "\\$&");
}

const HEX_RADIX = 16;
const UNICODE_ESCAPE_DIGITS = 4;
const BYTE_DIGITS = 2;

// A hex digit in either case, as `\u006d` and `%2f` may be written.
function hexDigits(hex: string): string {
  return [...hex]
    .map((digit) => (/[a-f]/.test(digit) ? `[${digit}${digit.toUpperCase()}]` : digit))
    .join("");
}

const UTF8 = new TextEncoder();

// Every way a body may write `char`: as it is, as a `\u` escape, URL-encoded, as JSON escapes it
// (`\"`, `\\`, `\n`), `/` as `\/` and a space as a form's `+`.
function characterForms(char: string): string[] {
  const codeUnits = Array.from({ length: char.length }, (_, index) => char.charCodeAt(index));
  const unicodeEscape = codeUnits
    .map(
      (unit) => `\\\\u${hexDigits(unit.toString(HEX_RADIX).padStart(UNICODE_ESCAPE_DIGITS, "0"))}`,
    )
    .join("");
  const urlEncoded = [...UTF8.encode(char)]
    .map((byte) => `%${hexDigits(byte.toString(HEX_RADIX).padStart(BYTE_DIGITS, "0"))}`)
    .join("");
  const forms = [regExpLiteral(char), unicodeEscape, urlEncoded];
  const jsonEscaped = JSON.stringify(char).slice(1, -1);
  if (jsonEscaped !== char) {
    forms.push(regExpLiteral(jsonEscaped));
  }
  if (char === "/") {
    forms.push(regExpLiteral("\\/"));
  }
  if (char === " ") {
    forms.push(regExpLiteral("+"));
  }
  return forms;
}

// A `\` or a `%` is itself the start of another character's escape, so matching a secret holding
// either one character at a time backtracks without bound; such a secret is matched in each form
// written whole, the longest first, so an escaped echo is redacted as one.
const ESCAPE_START = /[\\%]/;

function redactWhole(body: string, secret: string): string {
  const urlEncoded = encodeURIComponent(secret);
  const forms = [
    secret,
    JSON.stringify(secret).slice(1, -1),
    urlEncoded,
    urlEncoded.replaceAll("%20", "+"),
  ].toSorted((a, b) => b.length - a.length);
  return body.replace(new RegExp(forms.map(regExpLiteral).join("|"), "g"), REDACTED);
}

// A server or a proxy may echo a secret escaped or encoded, one character at a time, which an exact
// match would miss and a reader would decode, so every form of each character is matched, after
// the echoes as written, which an encoded echo before them could otherwise overlap.
function redactSecret(body: string, secret: string): string {
  if (ESCAPE_START.test(secret)) {
    return redactWhole(body, secret);
  }
  const pattern = [...secret].map((char) => `(?:${characterForms(char).join("|")})`).join("");
  return body.replaceAll(secret, REDACTED).replace(new RegExp(pattern, "g"), REDACTED);
}
