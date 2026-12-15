// What `npm run brief` writes: the playbooks an app is built from, and BRIEF.md's picks block with
// its System section and the instance read its look comes from.
// Each playbook is `references/playbook-<name>.md` in the `data-app-ui` skill.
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

// `--playbook none`: a request no playbook's job fits, held to the floor alone, with the
// components as vocabulary. A better layout for a playbook's job keeps the playbook.
export const NO_PLAYBOOK = "none";

export type BriefPlaybook = PlaybookName | typeof NO_PLAYBOOK;

// What the brief says of the look: BRIEF.md's Instance line, and the look src/look.ts holds.
interface BriefLook {
  instance: string;
  look: LookSeeds;
}

// The picks block: one recital of every decision, ending in the line the final message carries.
export function briefTemplate(
  playbook: BriefPlaybook | null,
  { instance, look }: BriefLook,
): string {
  const playbookName = playbook ?? `<one of: ${PLAYBOOK_NAMES.join(", ")}, ${NO_PLAYBOOK}>`;
  return [
    "# Brief",
    "",
    "Request: <the user's request, in one line>",
    "Ideas: <none, when the request names its job, reader or form; else the letter you build, why, and whether it has actions>",
    "  A. <a tool with actions, its playbook: a pitch from this data; who it's for; what makes it striking>",
    "  B. <an idea of another kind, or delete with A and C when Ideas is none>",
    "  C. <an idea of a third kind>",
    `Playbook: ${playbookName}`,
    "Job: <the job in the request this playbook serves>",
    "Compositions:",
    "  1. <a composition for this job and data, in one line: the playbook's layout adapted, or your own that answers its questions better>",
    "  2. <a different one, in one line>",
    "  3. <a third, or delete this line>",
    "Pick: <1, 2 or 3>, because <why it wins for this job and this data>",
    "Mirror test: <what in this request, not habit, decided the pick>",
    "Signature: <the one object this app is known by: the queue, the ledger, the board by day>",
    instance,
    `Look: ${look.name}, accent ${look.accent}: <where the brand goes in this app: the primary action, the selection, the first series>`,
    ...systemTemplate(playbook),
    "Waivers: none",
    "Tell the user: <one line: the playbook built, and why it fits the request>",
    "",
  ].join("\n");
}

// Internal apps: a list, a record and a decision. Their System marks the component that draws the
// record `(record)`: the template's `RecordPane` or one of the app's own.
export const INTERNAL_PLAYBOOKS: readonly PlaybookName[] = ["desk", "form-tool", "board"];

// The System section: this app's own small design system, written before any UI code. The look
// covers colour and font and src/index.css the type and space scales; the rest is the page as a
// tree of the parts it draws, the template's or its own, and each with its variants and why.
function systemTemplate(playbook: BriefPlaybook | null): string[] {
  const component = "<component>: <the variants and states this app uses>; <why this app needs it>";
  const record =
    playbook !== null && isPlaybookName(playbook) && INTERNAL_PLAYBOOKS.includes(playbook)
      ? ["    - <component> (record): <the item as the document it is>; <its states>; <why>"]
      : [];
  return [
    "System:",
    "  Intent: <one line: what this interface should feel like to the person using it, and why>",
    "  Tree: <the page as a tree of the parts it draws: the template's (references/components.md), your own, or both>",
    "  Components:",
    ...record,
    `    - ${component}`,
    `    - ${component}`,
  ];
}
