// What `npm run brief` writes: the playbooks an app is built from, and BRIEF.md's picks block.
// Each playbook is `references/playbook-<name>.md` in the `data-app-ui` skill.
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

// The picks block: one recital of every decision, ending in the line the final message carries.
export function briefTemplate(playbook: PlaybookName | null): string {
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
    "Look: <the name in src/look.ts>: <who uses it, where, under what light>, so <light or dark>; <Restrained, or Committed and the region it owns>; not <the category's default palette>; accent <#RRGGBB>, <what it means in this product>; second <#RRGGBB>",
    "Waivers: none",
    "Tell the user: <one line: the playbook built, and why it fits the request>",
    "",
  ].join("\n");
}
