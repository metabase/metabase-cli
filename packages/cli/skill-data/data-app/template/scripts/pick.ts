// How `npm run look` deals looks: code deals a varied hand of three, the agent picks one. Each look
// in src/looks.ts scores by the request's words its keywords match, a rare keyword counting more;
// the hand spreads across ground bands and accent hues; and a hash of the app's name breaks ties, so the
// same request always gets the same hand.
import { LOOKS } from "../src/looks";
import type { Band, CatalogueLook, LookSeeds } from "../src/looks";
import { toOklch } from "../src/tokens";

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const MIX_FIRST = 0x85ebca6b;
const MIX_SECOND = 0xc2b2ae35;

export const HAND_SIZE = 3;
// A keyword at most this many looks share is rare, and scores RARE_WEIGHT instead of 1.
const RARE_SHARE = 2;
const RARE_WEIGHT = 3;
// A look this many points behind the best may still be dealt for a different band.
const BAND_SLACK = 2;
// Two looks whose hues sit closer than this read as one color.
const MIN_HAND_HUE_GAP = 60;
// A neutral accent (black, grey) has no hue, so it sits apart from every colored one.
const NEUTRAL_CHROMA = 0.02;
const NEUTRAL_GAP = 180;

// Each is `references/playbook-<name>.md` in the `data-app-ui` skill.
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

// FNV-1a, 32 bits, then murmur3's finalizer: the same on every run and machine.
export function hashText(text: string): number {
  let hash = FNV_OFFSET;
  for (const char of text) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, MIX_FIRST);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, MIX_SECOND);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

function wordsOf(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return new Set(words.flatMap((word) => [word, word.replace(/e?s$/, "")]));
}

function keywordWeight(keyword: string): number {
  const sharing = LOOKS.filter((look) => look.keywords.includes(keyword)).length;
  return sharing <= RARE_SHARE ? RARE_WEIGHT : 1;
}

// Which bands a hand may come from. "auto" deals a dark look only when its keywords match.
export type BandChoice = "auto" | "light" | "dark";

const DARK_ASK = /\bdark\s+(?:mode|theme|look|background|ui)\b/i;
const LIGHT_ASK = /\blight\s+(?:mode|theme|look|background|ui)\b/i;

// A request that asks for dark or light by name decides the bands.
export function bandsAsked(request: string): BandChoice {
  if (DARK_ASK.test(request)) {
    return "dark";
  }
  return LIGHT_ASK.test(request) ? "light" : "auto";
}

export interface DealRequest {
  // The app's name as the user or `data_app.yaml` gives it.
  name: string;
  // The user's request, as written.
  request: string;
  bands: BandChoice;
}

export interface DealtLook {
  look: CatalogueLook;
  fit: number;
  // The request's words that matched the look's keywords.
  matched: string[];
}

interface RankedLook {
  card: DealtLook;
  tieBreak: number;
}

function scored(look: CatalogueLook, words: Set<string>): DealtLook {
  const matched = look.keywords.filter((keyword) => words.has(keyword));
  const fit = matched.reduce((total, keyword) => total + keywordWeight(keyword), 0);
  return { look, fit, matched };
}

function eligible({ look, fit }: DealtLook, bands: BandChoice): boolean {
  if (bands === "dark") {
    return look.band === "dark";
  }
  if (bands === "light") {
    return look.band !== "dark";
  }
  return look.band !== "dark" || fit > 0;
}

function hueOf(look: LookSeeds): number | null {
  const accent = toOklch(look.accent);
  return accent.c < NEUTRAL_CHROMA ? null : accent.h;
}

export function lookHueGap(first: LookSeeds, second: LookSeeds): number {
  const [a, b] = [hueOf(first), hueOf(second)];
  if (a === null || b === null) {
    return a === b ? 0 : NEUTRAL_GAP;
  }
  const gap = Math.abs(a - b);
  return Math.min(gap, 360 - gap);
}

function apart(candidate: DealtLook, hand: DealtLook[]): boolean {
  return hand.every((dealt) => lookHueGap(dealt.look, candidate.look) >= MIN_HAND_HUE_GAP);
}

function newBand(candidate: DealtLook, hand: DealtLook[]): boolean {
  const bands = new Set<Band>(hand.map(({ look }) => look.band));
  return !bands.has(candidate.look.band);
}

const ahead = (first: RankedLook, second: RankedLook) =>
  first.card.fit > second.card.fit ||
  (first.card.fit === second.card.fit && first.tieBreak < second.tieBreak);

// Best fit first, ties in the order the name's hash gives them.
function rank(entries: RankedLook[]): DealtLook[] {
  const ranked: RankedLook[] = [];
  for (const entry of entries) {
    const at = ranked.findIndex((other) => ahead(entry, other));
    ranked.splice(at === -1 ? ranked.length : at, 0, entry);
  }
  return ranked.map(({ card }) => card);
}

// The next card: a new band within reach of the best fit and apart in hue, else any look apart in
// hue, else the best fit left.
function nextCard(ranked: DealtLook[], hand: DealtLook[]): DealtLook {
  const rest = ranked.filter((candidate) => !hand.includes(candidate));
  const best = rest[0];
  const inReach = (candidate: DealtLook) => candidate.fit >= best.fit - BAND_SLACK;
  return (
    rest.find((card) => inReach(card) && newBand(card, hand) && apart(card, hand)) ??
    rest.find((card) => apart(card, hand)) ??
    best
  );
}

// Three looks that fit the request, spread across bands and hues, best fit first.
export function dealLooks({ name, request, bands }: DealRequest): DealtLook[] {
  const words = wordsOf(`${name}\n${request}`);
  const key = name.trim().toLowerCase();
  const ranked = rank(
    LOOKS.map((look) => scored(look, words))
      .filter((card) => eligible(card, bands))
      .map((card) => ({ card, tieBreak: hashText(`${key}/${card.look.name}`) })),
  );
  const hand: DealtLook[] = [];
  while (hand.length < HAND_SIZE && hand.length < ranked.length) {
    hand.push(hand.length === 0 ? ranked[0] : nextCard(ranked, hand));
  }
  return hand;
}

export function findLook(name: string): CatalogueLook | null {
  const wanted = name.trim().toLowerCase();
  return LOOKS.find((look) => look.name.toLowerCase() === wanted) ?? null;
}

// A catalogue look's seeds, without the fields only the deal reads.
export function seedsOf({ name, band, ground, accent, second, shell, type }: LookSeeds): LookSeeds {
  return { name, band, ground, accent, second, shell, type };
}

export function describeLook(look: CatalogueLook): string {
  return `${look.name}: ${look.material} (${look.band} ${look.ground} ground, accent ${look.accent}, second ${look.second}, ${look.shell} shell, ${look.type} type)`;
}

export function lookModule(seeds: LookSeeds): string {
  return [
    "// The look's seeds: `npm run look -- --use <name>` replaces this file. A look the request names",
    '// (a brand color, "dark") goes in these same fields, and BRIEF.md says why.',
    'import type { LookSeeds } from "./looks";',
    "",
    `export const look: LookSeeds = ${JSON.stringify(seeds, null, 2).replace(/"(\w+)":/g, "$1:")};`,
    "",
  ].join("\n");
}

// The picks block: one recital of every decision, ending in the line the final message carries.
export function briefTemplate(hand: DealtLook[], playbook: PlaybookName | null): string {
  const playbookName = playbook ?? `<one of: ${PLAYBOOK_NAMES.join(", ")}>`;
  const dealt = hand.map(({ look }) => look.name).join(", ");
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
    `Look: <one of: ${dealt}>, because <why its ground and accent carry this request>`,
    "Waivers: none",
    "Tell the user: <one line: the playbook built, and why it fits the request>",
    "",
  ].join("\n");
}
