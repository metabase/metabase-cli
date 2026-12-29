import { ConfigError } from "../errors";
import type { OAuthTokens } from "../http/oauth";

export interface ApiKeyCredential {
  kind: "apiKey";
  apiKey: string;
}

export interface OAuthCredential {
  kind: "oauth";
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  clientId: string;
}

// A session id from a password login or the setup wizard, sent until it expires and never refreshed.
export interface SessionCredential {
  kind: "session";
  sessionId: string;
}

// No credential at all, for the endpoints Metabase answers before anyone signs in.
export interface AnonymousCredential {
  kind: "anonymous";
}

// What a caller persists and a refresh hands back.
export type Credential = ApiKeyCredential | OAuthCredential;

// How a transport signs its requests: a persisted credential, or one only a bootstrap holds.
export type TransportCredential = Credential | SessionCredential | AnonymousCredential;

// Returns a refreshed credential to retry with, or null when refresh is impossible/declined.
export type CredentialRefresher = () => Promise<Credential | null>;

export const API_KEY_HEADER = "x-api-key";
export const AUTHORIZATION_HEADER = "authorization";
export const SESSION_HEADER = "x-metabase-session";
const BEARER_PREFIX = "Bearer ";

// Refresh slightly before the server-side expiry so a request never races the boundary.
const EXPIRY_SKEW_MS = 60_000;

// Fallback access-token lifetime when the token endpoint omits `expires_in`.
export const DEFAULT_EXPIRES_IN_SECONDS = 3600;

export interface AuthHeader {
  name: string;
  value: string;
}

export function credentialAuthHeader(credential: TransportCredential): AuthHeader | null {
  switch (credential.kind) {
    case "apiKey": {
      return { name: API_KEY_HEADER, value: credential.apiKey };
    }
    case "oauth": {
      return { name: AUTHORIZATION_HEADER, value: BEARER_PREFIX + credential.accessToken };
    }
    case "session": {
      return { name: SESSION_HEADER, value: credential.sessionId };
    }
    case "anonymous": {
      return null;
    }
  }
}

// Header field values are Latin-1 octets, so a credential carrying anything above U+00FF cannot be
// sent at all. Without this check the first request dies inside `Headers.set` with a bare TypeError
// that names an index into a value it does not name, outside the taxonomy a caller catches.
const MAX_HEADER_CODE_UNIT = 0xff;
const LATIN1_CAUSE =
  "Header values are limited to Latin-1; a smart quote, ellipsis, or dash substituted during copy-paste is the usual cause.";

// `Headers` strips HTTP whitespace from both ends of a value, so a line break there is never sent.
// A line break inside the value, or a NUL anywhere, makes `Headers.set` throw a TypeError that
// quotes the whole value, the secret with it. Any other control character but a tab, at either end
// too, passes `Headers` and fails the request, which then reads as a server out of reach. U+0080 to
// U+009F are sent.
const NOT_HTTP_WHITESPACE = /[^\t\n\r ]/;
const NUL = 0x00;
const TAB = 0x09;
const LINE_FEED = 0x0a;
const CARRIAGE_RETURN = 0x0d;
const SPACE = 0x20;
const DELETE = 0x7f;
const LINE_BREAK_CAUSE =
  "Header values cannot hold a line break inside them; a value pasted across two lines is the usual cause.";
const NUL_CAUSE = "Header values cannot hold a NUL character.";
const CONTROL_CAUSE = "Header values cannot hold a control character other than a tab.";

interface CredentialSecret {
  field: string;
  value: string;
  // What the header value carries before the secret.
  prefix: string;
}

function headerBearingSecret(credential: TransportCredential): CredentialSecret | null {
  switch (credential.kind) {
    case "apiKey": {
      return { field: "apiKey", value: credential.apiKey, prefix: "" };
    }
    case "oauth": {
      return { field: "accessToken", value: credential.accessToken, prefix: BEARER_PREFIX };
    }
    case "session": {
      return { field: "sessionId", value: credential.sessionId, prefix: "" };
    }
    case "anonymous": {
      return null;
    }
  }
}

function unsendableCause(codeUnit: number, sent: string, sentIndex: number): string | null {
  if (codeUnit > MAX_HEADER_CODE_UNIT) {
    return LATIN1_CAUSE;
  }
  if (codeUnit === NUL) {
    return NUL_CAUSE;
  }
  if (codeUnit !== LINE_FEED && codeUnit !== CARRIAGE_RETURN) {
    const isRefusedControl = codeUnit === DELETE || (codeUnit < SPACE && codeUnit !== TAB);
    return isRefusedControl ? CONTROL_CAUSE : null;
  }
  const keptBefore = NOT_HTTP_WHITESPACE.test(sent.slice(0, sentIndex));
  const keptAfter = NOT_HTTP_WHITESPACE.test(sent.slice(sentIndex + 1));
  return keptBefore && keptAfter ? LINE_BREAK_CAUSE : null;
}

// The first character of a credential no header can carry, named without quoting the credential.
export interface UnsendableCharacter {
  field: string;
  index: number;
  codePoint: string;
  cause: string;
}

export function findUnsendableCharacter(
  credential: TransportCredential,
): UnsendableCharacter | null {
  const secret = headerBearingSecret(credential);
  if (secret === null) {
    return null;
  }
  const { field, value, prefix } = secret;
  const sent = prefix + value;
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    const cause = unsendableCause(codeUnit, sent, prefix.length + index);
    if (cause !== null) {
      const codePoint = `U+${codeUnit.toString(16).toUpperCase().padStart(4, "0")}`;
      return { field, index, codePoint, cause };
    }
  }
  return null;
}

export function assertCredentialHeaderSafe(credential: TransportCredential): void {
  const unsendable = findUnsendableCharacter(credential);
  if (unsendable === null) {
    return;
  }
  const { field, index, codePoint, cause } = unsendable;
  throw new ConfigError(
    `Credential field "${field}" has a character at index ${index} (${codePoint}) that cannot be sent in an HTTP header. ${cause}`,
  );
}

export function credentialSecrets(credential: TransportCredential): string[] {
  switch (credential.kind) {
    case "apiKey": {
      return [credential.apiKey];
    }
    case "oauth": {
      return [credential.accessToken, credential.refreshToken];
    }
    case "session": {
      return [credential.sessionId];
    }
    case "anonymous": {
      return [];
    }
  }
}

export function isOAuthExpired(credential: OAuthCredential, nowMs: number): boolean {
  const expiryMs = Date.parse(credential.expiresAt);
  // An unparseable expiry can't be trusted — fail safe by treating it as expired so the
  // credential is refreshed rather than used past an unknown lifetime.
  if (Number.isNaN(expiryMs)) {
    return true;
  }
  return expiryMs - EXPIRY_SKEW_MS <= nowMs;
}

export function expiresAtFromNow(expiresInSeconds: number, nowMs: number): string {
  return new Date(nowMs + expiresInSeconds * 1000).toISOString();
}

// Project a token-endpoint response onto an OAuthCredential. Shared by initial login and refresh so
// the access-token lifetime fallback lives in one place; the caller resolves the refresh token
// (required on login, retained-on-omission for refresh) and the client id.
export function oauthCredentialFromTokens(
  tokens: Pick<OAuthTokens, "access_token" | "expires_in">,
  refreshToken: string,
  clientId: string,
  nowMs: number,
): OAuthCredential {
  return {
    kind: "oauth",
    accessToken: tokens.access_token,
    refreshToken,
    expiresAt: expiresAtFromNow(tokens.expires_in ?? DEFAULT_EXPIRES_IN_SECONDS, nowMs),
    clientId,
  };
}
