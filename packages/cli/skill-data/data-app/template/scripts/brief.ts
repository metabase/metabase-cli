import type { LookSeeds } from "../src/kit/palette";
import { brandLine } from "./instance-look";

export const PLAYBOOKS = {} as const;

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
  look: LookSeeds;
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
    "Idea: <the one idea this app is built on, and why it fits this data and this reader: what it shows or lets people do that a generic page of this data wouldn't>",
    instance,
    ...(brand === null ? [] : [brandLine(brand)]),
    `Look: ${look.name}, accent ${look.accent}: <where the brand goes in this app: the primary action, the selection, the first series>`,
    "Tell the user: <one line: what you built, and why it fits the request>",
    "",
  ].join("\n");
}
