import { maskUserinfo } from "@metabase/client/url";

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

// The URL parser ends a URL's authority at the first `/`, `?`, `#` or `\`.
const AUTHORITY_END = /[/?#\\]/;

const AT_PAST_HOST =
  "an `@` follows its host, as when a password holds an unencoded `/`, `?` or `#`.";

// Why a URL is refused, or `null`. A password holding an unencoded `/`, `?` or `#` ends the host
// early, so the parser takes the user for the host and the password's start for a port, and leaves
// the rest of the password, and an `@`, in the path, query or fragment. No display can drop such a
// userinfo, so the URL is refused rather than guessed at.
export function atPastHostRefusal(url: string): string | null {
  const schemeEnd = url.indexOf("//");
  // A URL with no `//` has no authority, and the client refuses its scheme.
  if (schemeEnd === -1) {
    return null;
  }
  const authorityStart = schemeEnd + 2;
  const authorityLength = url.slice(authorityStart).search(AUTHORITY_END);
  const authorityEnd = authorityLength === -1 ? url.length : authorityStart + authorityLength;
  return url.lastIndexOf("@") > authorityEnd ? AT_PAST_HOST : null;
}
