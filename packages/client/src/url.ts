import { ConfigError } from "./errors";
import { REDACTED } from "./http/sanitize";

// Query parameters whose value is a credential: a token, an authorization code, a password.
const SECRET_QUERY_PARAMETERS: ReadonlySet<string> = new Set([
  "token",
  "access_token",
  "refresh_token",
  "code",
  "api_key",
  "password",
]);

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
const AUTHORITY_END = /[/?#\\]/;

const AT_PAST_HOST =
  "an `@` follows its host, as when a password holds an unencoded `/`, `?` or `#`.";

// Why a URL is refused, or `null`. A password holding an unencoded `/`, `?` or `#` ends the host
// early, so the parser takes the user for the host and the password's start for a port, and leaves
// the rest of the password, and an `@`, in the path, query or fragment. No display can drop such a
// userinfo, so the URL is refused rather than guessed at.
export function atPastHostRefusal(url: string): string | null {
  const authorityStart = url.indexOf("//") + 2;
  const authorityLength = url.slice(authorityStart).search(AUTHORITY_END);
  const authorityEnd = authorityLength === -1 ? url.length : authorityStart + authorityLength;
  return url.lastIndexOf("@") > authorityEnd ? AT_PAST_HOST : null;
}

// Drops credentials, query, and fragment for display, but keeps the path — a Metabase instance may
// be hosted under a subpath (https://my.org.com/metabase), and two instances on one host must stay
// distinguishable in `auth status` / `auth list` output. A URL `atPastHostRefusal` refuses is
// refused here too, in words that quote none of it.
export function displayUrl(input: string): string {
  const refusal = atPastHostRefusal(input);
  if (refusal !== null) {
    throw new ConfigError(refusal);
  }
  const parsed = new URL(input);
  const path = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${path}`;
}

// A URL for a message, with its userinfo, a password, masked: from `//` to the authority's last `@`,
// so an `@` in the path or query stays. A userinfo holding an unencoded `/`, `?`, `#` or `\` ends the
// authority early, and a password follows a `:`, so with a `:` before the URL's last `@` all up to
// that `@` is masked instead: no part of a password shows, at the cost of masking past a port. The
// rest is masked the same way, for a URL its path or query carries, or another run on after it. An
// `@` right after a `/` that no host follows, as a scoped npm package's (`/@metabase%2Fcli`), ends
// no userinfo. It walks the URL once, so a long run of `//` costs no more than its length.
export function maskUserinfo(url: string): string {
  const lastAt = lastUserinfoEnd(url);
  if (lastAt === -1) {
    return url;
  }
  const lastColonBeforeAt = url.lastIndexOf(":", lastAt);
  let masked = "";
  let position = 0;
  let nextAt = -1;
  for (;;) {
    const start = url.indexOf("//", position);
    if (start === -1) {
      return masked + url.slice(position);
    }
    const authorityStart = start + 2;
    masked += url.slice(position, authorityStart);
    if (authorityStart > lastAt) {
      return masked + url.slice(authorityStart);
    }
    if (lastColonBeforeAt >= authorityStart) {
      return `${masked}***${url.slice(lastAt)}`;
    }
    const authorityLength = url.slice(authorityStart).search(AUTHORITY_END);
    const authorityEnd = authorityLength === -1 ? url.length : authorityStart + authorityLength;
    if (nextAt < authorityStart) {
      nextAt = url.indexOf("@", authorityStart);
    }
    if (nextAt >= authorityEnd) {
      position = authorityStart;
    } else {
      masked += "***";
      position = url.lastIndexOf("@", authorityEnd - 1);
    }
  }
}

function lastUserinfoEnd(url: string): number {
  let at = url.lastIndexOf("@");
  while (at !== -1 && url[at - 1] === "/" && !followedByHost(url, at + 1)) {
    at = url.lastIndexOf("@", at - 1);
  }
  return at;
}

// A host name, or an IPv6 address in brackets, with an optional port, up to where an authority or a
// quoted URL ends. A scope's `%2F` is no part of one.
const HOST = /(?:\[[^\]\s"/?#\\@]*\]|[^\s"%/?#\\@:[\]]+)(?::\d*)?(?=[\s"/?#\\]|$)/y;

function followedByHost(url: string, index: number): boolean {
  HOST.lastIndex = index;
  return HOST.test(url);
}

// `url` fit to show in an error: its userinfo masked as `maskUserinfo` masks it, and the value of
// each `token`, `access_token`, `refresh_token`, `code`, `api_key` and `password` query parameter
// replaced with `[REDACTED]`. A parameter's name matches only as written, not percent-decoded or in
// another case, and the fragment is left as it is. Everything else is kept as written, encoding
// included, except that a URL with a `:` after its `//`, as a port's, and an `@` after its host is
// masked from the `//` to its last `@`, host included: `http://localhost:3000/a@b` reads
// `http://***@b`. A resource method percent-encodes `:` and `@` in the path parameters and the
// query it sends. It parses nothing, so it never throws.
export function redactUrl(url: string): string {
  return maskQuery(maskUserinfo(url));
}

function maskQuery(url: string): string {
  const fragmentStart = url.indexOf("#");
  const queryEnd = fragmentStart === -1 ? url.length : fragmentStart;
  const queryStart = url.slice(0, queryEnd).indexOf("?");
  if (queryStart === -1) {
    return url;
  }
  const query = url
    .slice(queryStart + 1, queryEnd)
    .split("&")
    .map(maskParameter)
    .join("&");
  return url.slice(0, queryStart + 1) + query + url.slice(queryEnd);
}

function maskParameter(parameter: string): string {
  const separator = parameter.indexOf("=");
  if (separator === -1 || separator === parameter.length - 1) {
    return parameter;
  }
  const name = parameter.slice(0, separator);
  return SECRET_QUERY_PARAMETERS.has(name) ? `${name}=${REDACTED}` : parameter;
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
