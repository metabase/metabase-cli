import { displayUrl, redactUrl } from "@metabase/client/url";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { Skew } from "@metabase/client/version/profile";

import { atPastHostRefusal } from "../../core/userinfo";
import { EMPTY_CELL } from "../../output/table";

const SKEW_LABEL: Readonly<Record<Skew, string>> = Object.freeze({
  supported: "supported",
  "older-than-known": `older than this CLI supports (v${KNOWN_RANGE.min} min)`,
  "newer-than-known": `newer than this CLI knows (v${KNOWN_RANGE.max} max)`,
  development: "development build (newer than every release)",
});

function pickProperty(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || !(key in value)) {
    return undefined;
  }
  const inner: unknown = Reflect.get(value, key);
  return inner;
}

function pickString(value: unknown, key: string): string | null {
  const inner = pickProperty(value, key);
  return typeof inner === "string" ? inner : null;
}

function pickBoolean(value: unknown, key: string): boolean | null {
  const inner = pickProperty(value, key);
  return typeof inner === "boolean" ? inner : null;
}

export function renderUserName(value: unknown): string {
  return pickString(value, "name") ?? EMPTY_CELL;
}

export function renderUserRole(value: unknown): string {
  const isAdmin = pickBoolean(value, "isAdmin");
  if (isAdmin === null) {
    return EMPTY_CELL;
  }
  return isAdmin ? "Admin" : "User";
}

export function renderAuthMethod(value: unknown): string {
  if (value === "oauth") {
    return "OAuth";
  }
  if (value === "apiKey") {
    return "API key";
  }
  return EMPTY_CELL;
}

export function renderVersionTag(value: unknown): string {
  return pickString(value, "tag") ?? EMPTY_CELL;
}

export function renderTimestamp(value: unknown): string {
  return typeof value === "string" ? value : EMPTY_CELL;
}

export function renderSkew(value: unknown): string {
  const parsed = Skew.safeParse(value);
  return parsed.success ? SKEW_LABEL[parsed.data] : EMPTY_CELL;
}

// A profile's URL as it may be shown: its origin and path. A stored URL that doesn't parse, or that
// parses with an `@` after its host, where the origin may be a user and the start of a password, is
// shown as written, with its userinfo and any token its query holds masked.
export function renderProfileUrl(url: string): string {
  if (atPastHostRefusal(url) !== null) {
    return redactUrl(url);
  }
  try {
    return displayUrl(url);
  } catch (error) {
    if (error instanceof TypeError) {
      return redactUrl(url);
    }
    throw error;
  }
}
