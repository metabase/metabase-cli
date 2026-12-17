// The URL parser ends a URL's authority at the first `/`, `?`, `#` or `\`.
export const AUTHORITY_END = /[/?#\\]/;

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

// A URL quoted in a message runs from `//` to the next space or quote; the quote keeps a match inside
// one JSON string.
const QUOTED_URL = /\/\/[^\s"]*/g;

// A userinfo as typed may hold a space, and in a JSON string an escaped quote, which end a quoted
// URL early; from `//` to an `@` on the same line, with nothing between that would end an authority
// or a JSON string, is a userinfo too.
const SPACED_USERINFO = /\/\/(?:[^\r\n"/?#\\@]|\\")*@/g;
const MASKED_USERINFO = "//***@";

// The message with the userinfo, a password, of every URL it quotes masked.
export function maskUrlUserinfo(text: string): string {
  return text
    .replace(QUOTED_URL, (url) => maskUserinfo(url))
    .replace(SPACED_USERINFO, MASKED_USERINFO);
}
