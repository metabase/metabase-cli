import type { OutgoingMessage } from "node:http";

// The preview's relay of Metabase's font files, which the page asks for under `app/fonts/` as in
// Metabase, to the instance `.env.local` names. It matches a font file's path only: a `..`, a
// backslash or an encoded dot or slash would reach another of the instance's paths.
export const INSTANCE_FONTS_PATH = String.raw`^/app/fonts/(?!.*(?:\.\.|\\|%2[eEfF]|%5[cC]))[^?#]+$`;

// The instance serves its font files without credentials, so the relay sends none: a cookie that
// another app set on `localhost` would otherwise reach it.
export function dropCredentials(request: OutgoingMessage): void {
  request.removeHeader("cookie");
  request.removeHeader("authorization");
}
