import type { Look } from "../src/kit/palette";
import { brandLine, lookPhrase } from "./instance-look";

export const PLAYBOOKS = {
  desk: "Desk",
  monitor: "Monitor",
  board: "Board",
  "form-tool": "Form-led tool",
} as const;

export type PlaybookName = keyof typeof PLAYBOOKS;

export const PLAYBOOK_NAMES = Object.keys(PLAYBOOKS).filter(isPlaybookName);

export function isPlaybookName(name: string): name is PlaybookName {
  return Object.prototype.hasOwnProperty.call(PLAYBOOKS, name);
}

export const NO_PLAYBOOK = "none";

export type BriefPlaybook = PlaybookName | typeof NO_PLAYBOOK;

interface BriefLook {
  instance: string;
  brand: string | null;
  look: Look;
}

export function briefTemplate(
  playbook: BriefPlaybook | null,
  { instance, brand, look }: BriefLook,
): string {
  const playbookName = playbook ?? `<one of: ${[...PLAYBOOK_NAMES, NO_PLAYBOOK].join(", ")}>`;
  return [
    "# Brief",
    "",
    "Request: <the user's request, in one line>",
    `Playbook: ${playbookName}`,
    "Job: <who uses this app, and the job it does for them>",
    "Layout: <the data's shape first (dates, two sources, people, a checklist, a few items that each take reading, a target…), then the layout from the playbook's Lay it out from the data where it has one, otherwise the layout that shape asks for, then whether the usual layout of this kind beats it, and why>",
    "Idea: <the one idea this app is built on, and why it fits this data and this reader: what it shows or lets people do that a generic page of this data wouldn't>",
    instance,
    ...(brand === null ? [] : [brandLine(brand)]),
    `Look: ${lookPhrase(look)}: <where the brand goes in this app: the primary action, the selection, the first series>`,
    "Tell the user: <one line: what you built, and why it fits the request>",
    "",
  ].join("\n");
}

// Internal tools: people act in them, so each runs an action, unless BRIEF.md says why it has none.
export const INTERNAL_PLAYBOOKS: readonly PlaybookName[] = ["desk", "form-tool", "board"];
