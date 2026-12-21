import { ConfigError } from "./errors";

export function normalizeUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new ConfigError("URL must start with http:// or https://");
  }
  return trimmed;
}

// The URL every request goes below: the configured one without its query or fragment. A path
// appended after them would land inside them, and a token they hold would travel in every request
// and reach every message that names its path. The message quotes no part of a URL that may hold a
// password.
export function requestBase(configuredUrl: string): string {
  let base: URL;
  try {
    base = new URL(configuredUrl);
  } catch {
    throw new ConfigError("the Metabase URL is not a valid URL");
  }
  base.search = "";
  base.hash = "";
  return base.toString().replace(/\/+$/, "");
}

// The URL parser ends a URL's authority at the first `/`, `?`, `#` or `\`.
export const AUTHORITY_END = /[/?#\\]/;

// Drops credentials, query, and fragment for display, but keeps the path — a Metabase instance may
// be hosted under a subpath (https://my.org.com/metabase), and two instances on one host must stay
// distinguishable in `auth status` / `auth list` output. A password holding an unencoded `/`, `?`,
// `#` or `\` ends the host early and leaves its rest, and an `@`, past the host, where the path
// would show it, so a URL with an `@` past its host is refused, in words that quote none of it.
export function displayUrl(input: string): string {
  const authorityStart = input.indexOf("//") + 2;
  const authorityLength = input.slice(authorityStart).search(AUTHORITY_END);
  const authorityEnd = authorityLength === -1 ? input.length : authorityStart + authorityLength;
  if (input.lastIndexOf("@") > authorityEnd) {
    throw new ConfigError(
      "an `@` follows its host, as when a password holds an unencoded `/`, `?` or `#`.",
    );
  }
  const parsed = new URL(input);
  const path = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${path}`;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isLoopbackHost(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

// Guard against a tampered or hostile authorization-server metadata document redirecting the
// CLI's OAuth secrets (authorization code, PKCE verifier, refresh token) to another host. Every
// endpoint the CLI sends secrets to must share the configured Metabase URL's origin, and must use
// https unless it is a loopback dev instance.
export function assertEndpointOrigin(endpoint: string, baseUrl: string, label: string): void {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new ConfigError(`OAuth ${label} is not a valid URL: ${endpoint}`);
  }
  const base = new URL(baseUrl);
  if (parsed.protocol !== "https:" && !isLoopbackHost(parsed.hostname)) {
    throw new ConfigError(`OAuth ${label} must use https: ${endpoint}`);
  }
  if (parsed.origin !== base.origin) {
    throw new ConfigError(
      `OAuth ${label} origin (${parsed.origin}) does not match the Metabase URL (${base.origin})`,
    );
  }
}
