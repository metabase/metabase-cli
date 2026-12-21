import { redactUrl } from "@metabase/client/url";

// A URL quoted in a message runs from `//` to the next space, quote or backtick, less the punctuation
// that ends a sentence; the quote keeps a match inside one JSON string.
const QUOTED_URL = /\/\/[^\s"`]*?(?=[.,;:)]*(?:[\s"`]|$))/g;

// A userinfo as typed may hold a space, and in a JSON string an escaped quote, which end a quoted
// URL early; from `//` to an `@` on the same line, with nothing between that would end an authority
// or a JSON string, is a userinfo too.
const SPACED_USERINFO = /\/\/(?:[^\r\n"/?#\\@]|\\")*@/g;
const MASKED_USERINFO = "//***@";

// The message with the userinfo of every URL it quotes masked, and each credential query parameter,
// such as a JDBC URL's `password`, redacted.
export function maskUrlUserinfo(text: string): string {
  return text
    .replace(QUOTED_URL, (url) => redactUrl(url))
    .replace(SPACED_USERINFO, MASKED_USERINFO);
}
