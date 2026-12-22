import { maskUserinfo, redactUrl } from "@metabase/client/url";

// A URL quoted in a message runs from `//` to the next space, quote or backtick, less the punctuation
// that ends a sentence; the quote keeps a match inside one JSON string.
const QUOTED_URL = /\/\/[^\s"`]*?(?=[.,;:)]*(?:[\s"`]|$))/g;

// A userinfo can hold a backtick, which ends a quoted URL before its `@`, so once the quoted URLs
// are masked, the userinfo is masked again over a run up to the next space or quote, whatever it
// holds, less the punctuation or backtick that ends it: a trailing `:` would move the `@` the mask
// ends at. Masking the quoted URLs first keeps a run's later `@` from being taken for one the
// quoted URL ends before.
const RUN_TO_SPACE = /\/\/[^\s"]*?(?=[.,;:)`]*(?:[\s"]|$))/g;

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
    .replace(RUN_TO_SPACE, (run) => maskUserinfo(run))
    .replace(SPACED_USERINFO, MASKED_USERINFO);
}
