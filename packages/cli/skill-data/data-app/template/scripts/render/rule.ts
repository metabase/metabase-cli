import type { PlaybookName } from "../brief";
import type { ViewFacts } from "../page-facts";
import type { ColorPair } from "./low-contrast";

export interface RenderSettings {
  brand: ColorPair[];
  playbook: PlaybookName | null;
}

export interface RenderRule<Name extends string> {
  name: Name;
  fix: string;
  check: (facts: ViewFacts, settings: RenderSettings) => string[];
}

export type Item<K extends keyof ViewFacts> = ViewFacts[K] extends (infer T)[] ? T : never;

const C0_LAST = 0x1f;
const DELETE = 0x7f;
const C1_LAST = 0x9f;
const LINE_SEPARATOR = 0x2028;
const PARAGRAPH_SEPARATOR = 0x2029;

// A newline, a line or paragraph separator, or a terminal's control code starts a line of its own.
function isControl(char: string): boolean {
  const code = char.charCodeAt(0);
  return (
    code <= C0_LAST ||
    (code >= DELETE && code <= C1_LAST) ||
    code === LINE_SEPARATOR ||
    code === PARAGRAPH_SEPARATOR
  );
}

// A page's labels are its own text, so no label can forge a line of the report: each run of control
// characters in one reads as one space, and a quote in it is escaped.
export function quoted(text: string): string {
  let oneLine = "";
  let inRun = false;
  for (const char of text) {
    const control = isControl(char);
    if (!control) {
      oneLine += char;
    } else if (!inRun) {
      oneLine += " ";
    }
    inRun = control;
  }
  const short = oneLine.length > 60 ? `${oneLine.slice(0, 57)}…` : oneLine;
  return `"${short.replace(/"/g, '\\"')}"`;
}
