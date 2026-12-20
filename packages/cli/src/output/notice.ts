import { maskUrlUserinfo } from "../core/userinfo";
import { clearProgressLine } from "./progress";
import { printableLines } from "./table";

export function warn(message: string): void {
  clearProgressLine();
  process.stderr.write(printableLines(maskUrlUserinfo(message)) + "\n");
}

// What sending a call the client's own checks would have refused risks, said both where the flag is
// offered and where it was used.
const PREFLIGHT_RISK =
  "may ignore or rewrite what it does not support and answer without saying so";

export const PREFLIGHT_SKIP_REMEDY = `If this server does support it, rerun with --skip-preflight; a server without it ${PREFLIGHT_RISK}.`;

export function preflightSkippedNotice(refusal: string): string {
  return `Skipped preflight: ${withoutFinalPeriod(refusal)}. A server without it ${PREFLIGHT_RISK}.`;
}

export function preflightUncheckedNotice(reason: string): string {
  return `Skipped preflight: could not check the server (${withoutFinalPeriod(reason)}), so the request went out unchecked. A server without a feature it needs ${PREFLIGHT_RISK}.`;
}

export function reloginNotice(profile: string, reason: string): string {
  return `${profile}: ${withoutFinalPeriod(reason)}. Run \`mb auth login --profile ${profile}\` to update the token.`;
}

function withoutFinalPeriod(text: string): string {
  return text.endsWith(".") ? text.slice(0, -1) : text;
}

const LIST_TRUNCATION_REMEDY = "narrow the selection or raise --max-bytes";

// A cut the cap could not make resumable still has a way out, and on the commands that know a
// better one than the generic advice — a whole-row read like `mb skills get` — that is the remedy
// worth printing.
export function listTruncationNotice(
  bytes: number,
  nextOffset?: number | null,
  hint?: string,
): string {
  const resume = typeof nextOffset === "number" ? `continue with --offset ${nextOffset}, ` : "";
  return `… cut at ${bytes} bytes; ${resume}${hint ?? LIST_TRUNCATION_REMEDY}`;
}

const ITEM_OVERSIZE_REMEDY = "narrow with --fields or raise the cap with --max-bytes <n>";

const SAVED_OVERSIZE_REMEDY =
  "read the saved record back with its get command, narrowed with --fields or under a larger --max-bytes (0 prints it whole)";

export function savedOversizeNotice(bytes: number, maxBytes: number, omitted: string): string {
  return `Saved. The response is ${bytes} bytes, over the ${maxBytes}-byte --max-bytes cap, so the output leaves out ${omitted}; ${SAVED_OVERSIZE_REMEDY}`;
}

// A write that applied and failed: its result is read back, never produced again by a rerun.
const APPLIED_OVERSIZE_REMEDY =
  "read it back with its get command, narrowed with --fields or under a larger --max-bytes (0 prints it whole), and don't send the write again";

export function appliedOversizeMessage(bytes: number, maxBytes: number): string {
  return itemOversizeMessage(bytes, maxBytes, APPLIED_OVERSIZE_REMEDY);
}

export function itemOversizeMessage(bytes: number, maxBytes: number, hint?: string): string {
  return `output is ${bytes} bytes, over the ${maxBytes}-byte --max-bytes cap; ${hint ?? ITEM_OVERSIZE_REMEDY}`;
}
