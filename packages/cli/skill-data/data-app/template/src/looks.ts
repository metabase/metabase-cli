// The catalogue an app's look is dealt from: seeds only. `npm run look` deals three looks that fit
// the request; the agent picks one, and `npm run look -- --use <name>` writes its seeds to
// src/look.ts. src/tokens.ts derives the grounds, every text level, tint, chart color and story
// ground from those few seeds, and `src/tokens.test.ts` checks the contrast of every look.

// A light or mid ground carries dark text; a dark one carries light text.
export const BANDS = ["light", "mid", "dark"] as const;
export type Band = (typeof BANDS)[number];
export type Mode = "light" | "dark";

export function modeOf(band: Band): Mode {
  return band === "dark" ? "dark" : "light";
}

// The top bar: white over the page, a tint of the accent, the accent itself, or a deep band.
export const SHELLS = ["quiet", "tint", "accent", "deep"] as const;
export type Shell = (typeof SHELLS)[number];

// System stacks, so a look ships no font file. A font from another site is a CSP violation; a woff2
// bundled with the app loads under `font-src 'self'`. "editorial" sets serif headlines over a
// sans body; "serif" sets both in the serif.
export const TYPES = ["sans", "grotesk", "humanist", "editorial", "serif", "rounded"] as const;
export type TypeName = (typeof TYPES)[number];

// The page under the cards: near-neutral, plain grey or leaning cool. Only a dark page leans warm:
// a light or mid one leaning warm reads as cream, the reflexive AI ground.
export const GROUNDS = ["warm", "cool", "neutral"] as const;
export type GroundTone = (typeof GROUNDS)[number];

// What src/look.ts holds: the seeds of one look.
export interface LookSeeds {
  // The catalogue's name, or the brand's for a requested look.
  name: string;
  band: Band;
  ground: GroundTone;
  // Vivid, at its own saturation: buttons, fills, the selection and the first chart series.
  // tokens.ts derives a darker accent ink for accent text.
  accent: string;
  // A second hue, apart from the accent's: the second chart series and the story grounds.
  second: string;
  shell: Shell;
  type: TypeName;
}

export interface CatalogueLook extends LookSeeds {
  // Words of the app's job, matched against its name and request. Never the dataset's subject
  // (a shop, a product), which every app on one instance shares.
  keywords: readonly string[];
  // The look in a line, for the deal.
  material: string;
}

// The accents are spread round the wheel on purpose; every ground stays near-neutral, so the color
// is in the content. A dark look is dealt only when its keywords match the request, or when the
// request asks for dark.
export const LOOKS: readonly CatalogueLook[] = [
  {
    name: "Ember",
    band: "light",
    ground: "neutral",
    accent: "#E8590C",
    second: "#1C7ED6",
    shell: "tint",
    type: "editorial",
    keywords: ["onboarding", "hire", "hiring", "welcome", "starter", "roster", "schedule"],
    material: "grey white, vivid orange and blue, serif headlines",
  },
  {
    name: "Lavender",
    band: "light",
    ground: "cool",
    accent: "#7048E8",
    second: "#F08C00",
    shell: "tint",
    type: "rounded",
    keywords: ["pause", "subscription", "membership", "member", "cancel", "churn", "leave"],
    material: "cool white, violet and amber, rounded type",
  },
  {
    name: "Graphite",
    band: "light",
    ground: "neutral",
    accent: "#0CA678",
    second: "#4263EB",
    shell: "deep",
    type: "grotesk",
    keywords: ["refund", "payout", "ledger", "invoice", "billing", "reconcile", "reconciliation"],
    material: "grey white, a near-black bar, emerald and blue, a tight grotesk",
  },
  {
    name: "Rosewood",
    band: "light",
    ground: "neutral",
    accent: "#D6336C",
    second: "#0C8599",
    shell: "quiet",
    type: "editorial",
    keywords: ["feedback", "rating", "complaint", "wishlist", "fashion", "beauty", "loyalty"],
    material: "grey white, rose and teal, serif headlines",
  },
  {
    name: "Saffron",
    band: "light",
    ground: "neutral",
    accent: "#E67700",
    second: "#5F3DC4",
    shell: "accent",
    type: "grotesk",
    keywords: ["target", "quota", "commission", "pipeline", "deal", "forecast", "territory"],
    material: "grey white, a saffron top bar, saffron and violet",
  },
  {
    name: "Olive",
    band: "light",
    ground: "neutral",
    accent: "#5C940D",
    second: "#E8590C",
    shell: "quiet",
    type: "humanist",
    keywords: ["kitchen", "prep", "recipe", "ingredient", "waste", "spoilage", "batch"],
    material: "grey white, lime green and orange, a humanist sans",
  },
  {
    name: "Moss",
    band: "light",
    ground: "neutral",
    accent: "#2F9E44",
    second: "#AE3EC9",
    shell: "deep",
    type: "sans",
    keywords: ["sustainability", "energy", "garden", "farm", "harvest", "carbon", "plant"],
    material: "grey white, a deep green bar, green and magenta",
  },
  {
    name: "Jade",
    band: "light",
    ground: "cool",
    accent: "#099268",
    second: "#F76707",
    shell: "tint",
    type: "sans",
    keywords: ["health", "clinic", "patient", "care", "wellness", "appointment", "visit"],
    material: "cool white, jade and orange, a clean sans",
  },
  {
    name: "Glacier",
    band: "light",
    ground: "cool",
    accent: "#1098AD",
    second: "#E64980",
    shell: "quiet",
    type: "grotesk",
    keywords: ["support", "ticket", "helpdesk", "sla", "escalation", "triage", "queue"],
    material: "cool white, cyan and pink, a tight grotesk",
  },
  {
    name: "Harbor",
    band: "light",
    ground: "cool",
    accent: "#1C7ED6",
    second: "#F59F00",
    shell: "accent",
    type: "sans",
    keywords: ["shipping", "logistics", "delivery", "fleet", "route", "dispatch", "freight"],
    material: "cool white, a blue top bar, blue and amber",
  },
  {
    name: "Cobalt",
    band: "light",
    ground: "neutral",
    accent: "#4263EB",
    second: "#12B886",
    shell: "quiet",
    type: "grotesk",
    keywords: ["usage", "feature", "adoption", "signup", "funnel", "experiment", "retention"],
    material: "grey white, cobalt and mint, a tight grotesk",
  },
  {
    name: "Orchid",
    band: "light",
    ground: "neutral",
    accent: "#AE3EC9",
    second: "#0CA678",
    shell: "deep",
    type: "editorial",
    keywords: ["event", "booking", "reservation", "venue", "guest", "class", "workshop"],
    material: "grey white, a deep plum bar, orchid and emerald, serif headlines",
  },
  {
    name: "Signal",
    band: "mid",
    ground: "cool",
    accent: "#E03131",
    second: "#1098AD",
    shell: "deep",
    type: "grotesk",
    keywords: ["alert", "incident", "risk", "fraud", "security", "outage", "flag"],
    material: "cool grey a step deeper, a deep red bar, red and cyan",
  },
  {
    name: "Fjord",
    band: "mid",
    ground: "cool",
    accent: "#1971C2",
    second: "#F08C00",
    shell: "tint",
    type: "editorial",
    keywords: ["compliance", "audit", "policy", "contract", "legal", "renewal", "approval"],
    material: "steel grey a step deeper, blue and amber, serif headlines",
  },
  {
    name: "Lichen",
    band: "mid",
    ground: "neutral",
    accent: "#2B8A3E",
    second: "#C2255C",
    shell: "quiet",
    type: "sans",
    keywords: ["field", "survey", "inspection", "site", "maintenance", "asset", "repair"],
    material: "grey a step deeper, pine green and raspberry, white cards",
  },
  {
    name: "Tide",
    band: "mid",
    ground: "neutral",
    accent: "#0C9488",
    second: "#E8590C",
    shell: "accent",
    type: "humanist",
    keywords: ["reorder", "stock", "stockout", "inventory", "supply", "supplier", "warehouse"],
    material: "grey a step deeper, a teal top bar, teal and orange, a humanist sans",
  },
  {
    name: "Ink",
    band: "dark",
    ground: "cool",
    accent: "#4DABF7",
    second: "#FFA94D",
    shell: "quiet",
    type: "grotesk",
    keywords: ["live", "ops", "operations", "realtime", "uptime", "latency", "oncall"],
    material: "blue-black, sky blue and orange, a tight grotesk",
  },
  {
    name: "Onyx",
    band: "dark",
    ground: "neutral",
    accent: "#FCC419",
    second: "#74C0FC",
    shell: "tint",
    type: "humanist",
    keywords: ["night", "overnight", "evening", "shift", "late", "bar", "rush"],
    material: "graphite black, amber and sky, a humanist sans",
  },
  {
    name: "Slate",
    band: "dark",
    ground: "cool",
    accent: "#38D9A9",
    second: "#B197FC",
    shell: "quiet",
    type: "sans",
    keywords: ["trading", "market", "price", "pricing", "anomaly", "monitoring", "control"],
    material: "slate black, mint and lilac, a clean sans",
  },
  {
    name: "Aubergine",
    band: "dark",
    ground: "cool",
    accent: "#F783AC",
    second: "#63E6BE",
    shell: "deep",
    type: "rounded",
    keywords: ["campaign", "launch", "stream", "media", "music", "party", "social"],
    material: "cool black, a deep aubergine bar, pink and mint, rounded type",
  },
];

// State fills per mode, for dots, bars and chart series: an amber warning, then the negative, then
// the positive, each a tenth of OKLCH lightness from the next, so the three part without hue.
// tokens.ts moves each only as far as a mark needs to show on the look's grounds, and derives the
// ink its text takes.
export const TONE_SEEDS: Record<Mode, Record<"positive" | "warning" | "negative", string>> = {
  light: { positive: "#0C5823", warning: "#B47800", negative: "#B82A24" },
  dark: { positive: "#30A054", warning: "#FFC358", negative: "#F6857A" },
};

// A hue per person, company or store. A light look puts white initials on them; a dark look puts
// its own ground on lighter hues.
export const IDENTITY_SEEDS: Record<Mode, readonly string[]> = {
  light: ["#C2410C", "#4F5BD5", "#0F7A7E", "#3D7A1F", "#8A4FB8", "#B4245D", "#8A5D00", "#2563C9"],
  dark: ["#F2955F", "#9AA5F5", "#5CCFD3", "#93D46E", "#C9A2F0", "#F28DB4", "#E8C25A", "#7FB2F5"],
};

// Chart series after the accent, in order; a hue too close to the accent's is skipped.
// Hues a category's own name implies (a matcha drink green, a fruit tea red), muted under the
// accent so a category chart never outshouts the measure. Most categories have none and keep the
// look's chart colors.
export const CATEGORY_SEEDS = {
  red: "#C2504A",
  orange: "#D07A3A",
  amber: "#C99A2E",
  yellow: "#C7B23A",
  green: "#5E9A55",
  teal: "#3E9A93",
  blue: "#4A7FBF",
  purple: "#8466B5",
  pink: "#C2608F",
  brown: "#8A5A3B",
  tan: "#C4A27A",
  grey: "#8A8F98",
} as const;

export type HueName = keyof typeof CATEGORY_SEEDS;

export const CHART_SEEDS: Record<Mode, readonly string[]> = {
  light: [
    "#D46F26",
    "#17917F",
    "#D6455D",
    "#8661C9",
    "#B08712",
    "#2B8FC4",
    "#6F8A2E",
    "#C2410C",
    "#4F5BD5",
    "#B4245D",
    "#1C7ED6",
    "#2F9E44",
    "#E64980",
    "#7048E8",
  ],
  dark: [
    "#F2A541",
    "#4FD1B5",
    "#F27A8C",
    "#B59CF2",
    "#E8D36A",
    "#6FB8F5",
    "#9BD36E",
    "#F29F7A",
    "#9AA5F5",
    "#F28DB4",
    "#74C0FC",
    "#8CE99A",
    "#FFA8A8",
    "#E599F7",
  ],
};

export const WHITE = "#FFFFFF";
export const BLACK = "#000000";
// Text on a light look, tinted toward the accent by tokens.ts, and the ink of its shadows.
export const NEAR_BLACK = "#1C1B1A";
// Text on a dark look: warmer than white, never pure white.
export const NEAR_WHITE = "#ECEAE4";
