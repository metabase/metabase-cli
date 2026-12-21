import { z } from "zod";

import { parseJson, parseJsonResult } from "../json";
import { isPlainObject } from "../predicates";

const SECRET_HEADER_NAMES = new Set([
  "authorization",
  "x-api-key",
  "x-metabase-session",
  "cookie",
  "set-cookie",
  "proxy-authorization",
]);

export const REDACTED = "[REDACTED]";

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

const SECRET_KEY_WORDS: ReadonlySet<string> = new Set([
  "password",
  "pass",
  "passphrase",
  "secret",
  "token",
]);
const KEY_WORDS: ReadonlySet<string> = new Set(["key", "keystore"]);
// Whole credentials whose names fit no pattern: Mongo's connection URI, BigQuery's key file.
const SECRET_KEY_NAMES: ReadonlySet<string> = new Set(["conn-uri", "service-account-json"]);
const KEY_NAME_SEPARATOR = /[-_]/;
// A database connection sends a secret field's content under the field's name and `value`, beside
// its `-path` and `-options`, and a setting that stands in for another ends in `override`.
const QUALIFIER_WORDS: ReadonlySet<string> = new Set(["value", "override"]);

/**
 * Whether a JSON body key holds a credential, judged by its last word, case aside, the words split
 * at `-` and `_`: `password`, `pass`, `passphrase`, `secret` or `token`, or `key` or `keystore`
 * after another word, as `tunnel-private-key` (a bare `key` names no credential). A last word
 * `value` or `override` is dropped and the rest judged so, as `ssl-key-password-value` and
 * `email-smtp-password-override`. `conn-uri` and `service-account-json` are credentials whole.
 */
export function isSecretKey(name: string): boolean {
  const lower = name.toLowerCase();
  if (SECRET_KEY_NAMES.has(lower)) {
    return true;
  }
  const words = lower.split(KEY_NAME_SEPARATOR);
  const last = words.at(-1);
  const qualified = last !== undefined && QUALIFIER_WORDS.has(last);
  return namesSecret(qualified ? words.slice(0, -1) : words);
}

function namesSecret(words: readonly string[]): boolean {
  const last = words.at(-1);
  if (last === undefined) {
    return false;
  }
  return SECRET_KEY_WORDS.has(last) || (KEY_WORDS.has(last) && words.length > 1);
}

/**
 * The non-empty strings `json` holds under a key `isSecretKey` matches, at any depth. Any other
 * value under such a key is passed over unread: a query names its template tags and column settings
 * as its author chose, and their values are objects.
 */
export function bodySecrets(json: unknown): string[] {
  if (Array.isArray(json)) {
    return json.flatMap((item: unknown) => bodySecrets(item));
  }
  if (!isPlainObject(json)) {
    return [];
  }
  return Object.entries(json).flatMap(([key, value]) => {
    if (!isSecretKey(key)) {
      return bodySecrets(value);
    }
    return typeof value === "string" && value !== "" ? [value] : [];
  });
}

// A string whole, escapes and all, and the `:` that makes it an object key. Matched only in a body
// that parses as JSON, where no `"` stands outside a string.
const JSON_STRING = /"((?:[^"\\]|\\.)*)"(\s*:)?/g;

// A JSON body is masked inside its string values alone: a secret that is also a word of the answer,
// as the password `password` is of `{"errors":{"password":…}}`, would otherwise rename the field
// the server refused. Each value is masked decoded, since a server's message may quote a secret and
// the body escape that quoting again, and is written back escaped only when masking changed it, so
// the rest of the body keeps its bytes. The longest secret is masked first, so one that holds
// another, as a connection URI holds its password, is masked whole.
export function redactBody(body: string, ctx: RedactionContext): string {
  const redactors = [...ctx.knownSecrets]
    .filter((secret) => secret.length > 0)
    .toSorted((a, b) => b.length - a.length)
    .map((secret) => secretRedactor(secret));
  if (redactors.length === 0) {
    return body;
  }
  const redactText = (text: string): string =>
    redactors.reduce((result, redact) => redact(result), text);
  if (!parseJsonResult(body, z.unknown()).ok) {
    return redactText(body);
  }
  return body.replace(
    JSON_STRING,
    (token: string, content: string, keySeparator: string | undefined) =>
      keySeparator === undefined ? redactStringContent(content, redactText) : token,
  );
}

// Content without a `\` is its own decoding, so it is masked as it stands. Every string of a body
// that parsed decodes.
function redactStringContent(content: string, redactText: Redactor): string {
  if (!content.includes("\\")) {
    return `"${redactText(content)}"`;
  }
  const decoded = parseJson(`"${content}"`, z.string());
  const redacted = redactText(decoded);
  return redacted === decoded ? `"${content}"` : JSON.stringify(redacted);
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

function wholeForms(secret: string): RegExp {
  const urlEncoded = encodeURIComponent(secret);
  const forms = [
    secret,
    JSON.stringify(secret).slice(1, -1),
    urlEncoded,
    urlEncoded.replaceAll("%20", "+"),
  ].toSorted((a, b) => b.length - a.length);
  return new RegExp(forms.map(regExpLiteral).join("|"), "g");
}

type Redactor = (text: string) => string;

// A server or a proxy may echo a secret escaped or encoded, one character at a time, which an exact
// match would miss and a reader would decode, so every form of each character is matched, after
// the echoes as written, which an encoded echo before them could otherwise overlap. The pattern is
// built once and matched against every string of a body.
function secretRedactor(secret: string): Redactor {
  if (ESCAPE_START.test(secret)) {
    const whole = wholeForms(secret);
    return (text) => text.replace(whole, REDACTED);
  }
  const pattern = [...secret].map((char) => `(?:${characterForms(char).join("|")})`).join("");
  const characters = new RegExp(pattern, "g");
  return (text) => text.replaceAll(secret, REDACTED).replace(characters, REDACTED);
}
