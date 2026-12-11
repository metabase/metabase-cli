// What `npm run brief` writes: the playbooks an app is built from, and BRIEF.md's picks block with
// its System section; and how `npm run roll` picks one of the brief's candidate palettes.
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
    "Rut: <the category's default palette>; <your own first instinct for this app>; both excluded",
    "Palettes:",
    ...CANDIDATE_LABELS.map(
      (label) =>
        `  ${label}. <a reading of the subject unlike the others>: <light, mid or dark> <neutral or cool> ground, accent <#RRGGBB>, second <#RRGGBB>, <type>`,
    ),
    `Roll: ${UNROLLED}`,
    "Look: <the name in src/look.ts>, the rolled <P1 to P5>: <who uses it, where, under what light>, so <light or dark>; <Restrained, or Committed and the region it owns>; accent <#RRGGBB>, <what it means in this reading>; second <#RRGGBB>",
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
// covers colour; the rest is the app's to decide, with each component it builds and why.
function systemTemplate(playbook: PlaybookName | null): string[] {
  const component = "<component name>: <its variants>; <its states>; <why this app needs it>";
  const record =
    playbook !== null && INTERNAL_PLAYBOOKS.includes(playbook)
      ? [`    - <component name> (record): <the item as the document it is>; <its states>; <why>`]
      : [];
  return [
    "System:",
    "  Intent: <one line: what this interface should feel like to the person using it, and why>",
    "  Type: <the look's faces, and each size in use with its job: the title, body and table, labels>",
    "  Space: <the step, and the gaps inside a region, between regions and between sections>",
    "  Shape: <the radii, the one elevation (a border or a shadow), the page's widths>",
    "  Components:",
    ...record,
    `    - ${component}`,
    `    - ${component}`,
  ];
}

// The brief's candidate palettes, one line each, and the roll that picks one by position.
export const CANDIDATE_LABELS = ["P1", "P2", "P3", "P4", "P5"] as const;
export type CandidateLabel = (typeof CANDIDATE_LABELS)[number];
const UNROLLED = "<written by npm run roll>";
const CANDIDATE_LINE = /^\s+(P[1-5])\.\s+(\S.*)$/;
const PLACEHOLDER = /<[^>]+>/;

export interface Candidate {
  label: CandidateLabel;
  line: string;
}

function isCandidateLabel(text: string): text is CandidateLabel {
  return CANDIDATE_LABELS.some((label) => label === text);
}

// The brief's filled candidate palettes, in order.
export function candidatesOf(brief: string): Candidate[] {
  return brief.split("\n").flatMap((line) => {
    const match = CANDIDATE_LINE.exec(line);
    const label = match?.[1] ?? "";
    const rest = match?.[2] ?? "";
    return isCandidateLabel(label) && !PLACEHOLDER.test(rest) ? [{ label, line: rest }] : [];
  });
}

// The candidate the brief's Roll line names, or null before the roll.
export function rolledLabel(brief: string): CandidateLabel | null {
  const line = brief.split("\n").find((candidate) => candidate.startsWith("Roll:")) ?? "";
  const value = line.slice("Roll:".length).trim();
  return isCandidateLabel(value) ? value : null;
}

export interface Rolled {
  brief: string;
  candidate: Candidate;
}

// Writes the roll into the brief: `index` 1 to 5 picks that candidate by position. A brief
// without five filled candidates, a filled Rut line and an open Roll line answers why instead.
export function applyRoll(brief: string, index: number): Rolled | string {
  const candidates = candidatesOf(brief);
  if (candidates.length !== CANDIDATE_LABELS.length) {
    return `BRIEF.md has ${candidates.length} filled candidate palettes, not ${CANDIDATE_LABELS.length}: fill in P1 to P5 first.`;
  }
  const lines = brief.split("\n");
  const rut = lines.find((line) => line.startsWith("Rut:")) ?? "";
  if (rut === "" || PLACEHOLDER.test(rut)) {
    return "BRIEF.md's Rut line is not filled in: name the category's default and your first instinct first.";
  }
  const rolled = rolledLabel(brief);
  if (rolled !== null) {
    return `BRIEF.md already rolled ${rolled}: build it.`;
  }
  const at = lines.findIndex((line) => line.startsWith("Roll:"));
  const candidate = candidates[index - 1];
  if (at === -1 || candidate === undefined) {
    return "BRIEF.md has no Roll line.";
  }
  lines[at] = `Roll: ${candidate.label}`;
  return { brief: lines.join("\n"), candidate };
}
