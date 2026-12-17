import type { ViewFacts } from "../page-facts";
import type { ColorPair } from "./low-contrast";

export interface RenderSettings {
  brand: ColorPair[];
}

export interface RenderRule<Name extends string> {
  name: Name;
  fix: string;
  check: (facts: ViewFacts, settings: RenderSettings) => string[];
}

export type Item<K extends keyof ViewFacts> = ViewFacts[K] extends (infer T)[] ? T : never;

export function quoted(text: string): string {
  const short = text.length > 60 ? `${text.slice(0, 57)}…` : text;
  return `"${short}"`;
}

export function quotedList(texts: string[], count: number): string {
  return texts.slice(0, count).map(quoted).join(", ");
}
