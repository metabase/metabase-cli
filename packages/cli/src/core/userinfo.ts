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
