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

// What the brief says of the look: BRIEF.md's Instance line, and the look src/look.ts holds.
interface BriefLook {
  instance: string;
  look: LookSeeds;
}

// The picks block: one recital of every decision, ending in the line the final message carries.
export function briefTemplate(
  playbook: PlaybookName | null,
  { instance, look }: BriefLook,
): string {
  const playbookName = playbook ?? `<one of: ${PLAYBOOK_NAMES.join(", ")}>`;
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
    "  1. <the playbook's reference layout, adapted to this request, in one line>",
    "  2. <a variation that keeps the playbook's signature, in one line>",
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

// Internal apps: a list, a record and a decision. Their System names the component that draws
// the record, marked `(record)`.
export const INTERNAL_PLAYBOOKS: readonly PlaybookName[] = ["desk", "form-tool", "board"];

// The System section: this app's own small design system, written before any UI code. The look
// covers colour and font; the rest is the app's to decide, with each component it builds and why.
function systemTemplate(playbook: PlaybookName | null): string[] {
  const component = "<component name>: <its variants>; <its states>; <why this app needs it>";
  const record =
    playbook !== null && INTERNAL_PLAYBOOKS.includes(playbook)
      ? [`    - <component name> (record): <the item as the document it is>; <its states>; <why>`]
      : [];
  return [
    "System:",
    "  Intent: <one line: what this interface should feel like to the person using it, and why>",
    "  Type: the look's font; <each size in use with its job: the title, body and table, labels>",
    "  Space: <the step, and the gaps inside a region, between regions and between sections>",
    "  Shape: <the radii, the one elevation (a border or a shadow), the page's widths>",
    "  Components:",
    ...record,
    `    - ${component}`,
    `    - ${component}`,
  ];
}
