// What `npm run brief` writes: the playbooks, one per kind of app, and BRIEF.md with the instance
// read its look comes from. Each playbook is `references/playbook-<name>.md` in the `data-app-ui`
// skill: a kind's good practice and its floor, never a layout.
import type { LookSeeds } from "../src/kit/palette";

export const PLAYBOOKS = {
  desk: "Desk",
  monitor: "Monitor",
  board: "Board",
  "form-tool": "Form-led tool",
  "story-cards": "Story cards",
  deck: "Deck",
  "long-read": "Long read",
} as const;

export type PlaybookName = keyof typeof PLAYBOOKS;

export const PLAYBOOK_NAMES = Object.keys(PLAYBOOKS).filter(isPlaybookName);

export function isPlaybookName(name: string): name is PlaybookName {
  return Object.prototype.hasOwnProperty.call(PLAYBOOKS, name);
}

// `--playbook none`: a request no kind fits, held to the floor alone.
export const NO_PLAYBOOK = "none";

export type BriefPlaybook = PlaybookName | typeof NO_PLAYBOOK;

// What the brief says of the look: BRIEF.md's Instance line, and the look src/look.ts holds.
interface BriefLook {
  instance: string;
  look: LookSeeds;
}

// The brief: the job, the agent's own idea for the app, the look, and the line the final message
// carries.
export function briefTemplate(
  playbook: BriefPlaybook | null,
  { instance, look }: BriefLook,
): string {
  const playbookName = playbook ?? `<one of: ${PLAYBOOK_NAMES.join(", ")}, ${NO_PLAYBOOK}>`;
  return [
    "# Brief",
    "",
    "Request: <the user's request, in one line>",
    `Playbook: ${playbookName}`,
    "Job: <who uses this app, and the job it does for them>",
    "Idea: <the one idea this app is built on, and why it fits this data and this reader: what it shows or lets people do that a generic page of this data wouldn't>",
    instance,
    `Look: ${look.name}, accent ${look.accent}: <where the brand goes in this app: the primary action, the selection, the first series>`,
    "Tell the user: <one line: what you built, and why it fits the request>",
    "",
  ].join("\n");
}

// Internal tools: people act in them, so each runs an action.
export const INTERNAL_PLAYBOOKS: readonly PlaybookName[] = ["desk", "form-tool", "board"];
