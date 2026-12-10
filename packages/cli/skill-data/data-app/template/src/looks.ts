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

// The top bar: the page's wells, a tint of the accent, the accent itself, or a deep band.
export const SHELLS = ["quiet", "tint", "accent", "deep"] as const;
export type Shell = (typeof SHELLS)[number];

// System stacks only, since a webfont is a CSP violation. "editorial" sets serif headlines over a
// sans body; "serif" sets both in the serif.
export const TYPES = ["sans", "grotesk", "humanist", "editorial", "serif", "rounded"] as const;
export type TypeName = (typeof TYPES)[number];

// What src/look.ts holds: the seeds of one look.
export interface LookSeeds {
  // The catalogue's name, or the brand's for a requested look.
  name: string;
  band: Band;
  // Text-strength on the look's own ground; tokens.ts nudges it until it reads.
  accent: string;
  // The ground's OKLCH hue, at very low chroma. `null` takes the accent's hue, so each look's page
  // is its own tint; a neutral accent (black, grey) leaves the page neutral.
  groundHue: number | null;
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

// Light hues are spread round the wheel on purpose, not bunched in warm cream. A dark look is
// dealt only when its keywords match the request, or when the request asks for dark.
export const LOOKS: readonly CatalogueLook[] = [
  {
    name: "Ember",
    band: "light",
    accent: "#B4501A",
    groundHue: 80,
    shell: "tint",
    type: "editorial",
    keywords: ["onboarding", "hire", "hiring", "welcome", "starter", "roster", "schedule"],
    material: "cream page, burnt orange, serif headlines",
  },
  {
    name: "Lavender",
    band: "light",
    accent: "#7A3BC2",
    groundHue: null,
    shell: "tint",
    type: "rounded",
    keywords: ["pause", "subscription", "membership", "member", "cancel", "churn", "leave"],
    material: "lavender page, violet, rounded type",
  },
  {
    name: "Graphite",
    band: "light",
    accent: "#18181B",
    groundHue: null,
    shell: "deep",
    type: "grotesk",
    keywords: ["refund", "payout", "ledger", "invoice", "billing", "reconcile", "reconciliation"],
    material: "neutral grey page, black, a tight grotesk",
  },
  {
    name: "Rosewood",
    band: "light",
    accent: "#A3264F",
    groundHue: null,
    shell: "quiet",
    type: "editorial",
    keywords: ["feedback", "rating", "complaint", "wishlist", "fashion", "beauty", "loyalty"],
    material: "blush page, rose, serif headlines",
  },
  {
    name: "Saffron",
    band: "light",
    accent: "#8A5A00",
    groundHue: 45,
    shell: "accent",
    type: "grotesk",
    keywords: ["target", "quota", "commission", "pipeline", "deal", "forecast", "territory"],
    material: "apricot page, dark saffron, a saffron top bar",
  },
  {
    name: "Olive",
    band: "light",
    accent: "#56631A",
    groundHue: null,
    shell: "quiet",
    type: "humanist",
    keywords: ["kitchen", "prep", "recipe", "ingredient", "waste", "spoilage", "batch"],
    material: "pistachio page, olive, a humanist sans",
  },
  {
    name: "Moss",
    band: "light",
    accent: "#2F6B2A",
    groundHue: null,
    shell: "deep",
    type: "sans",
    keywords: ["sustainability", "energy", "garden", "farm", "harvest", "carbon", "plant"],
    material: "sage page, forest green, a deep green bar",
  },
  {
    name: "Jade",
    band: "light",
    accent: "#0A7A6A",
    groundHue: null,
    shell: "tint",
    type: "sans",
    keywords: ["health", "clinic", "patient", "care", "wellness", "appointment", "visit"],
    material: "mint page, jade, a clean sans",
  },
  {
    name: "Glacier",
    band: "light",
    accent: "#0B6A80",
    groundHue: null,
    shell: "quiet",
    type: "grotesk",
    keywords: ["support", "ticket", "helpdesk", "sla", "escalation", "triage", "queue"],
    material: "ice-blue page, glacier cyan, a tight grotesk",
  },
  {
    name: "Harbor",
    band: "light",
    accent: "#0B5FA5",
    groundHue: null,
    shell: "accent",
    type: "sans",
    keywords: ["shipping", "logistics", "delivery", "fleet", "route", "dispatch", "freight"],
    material: "mist page, harbor blue, a blue top bar",
  },
  {
    name: "Cobalt",
    band: "light",
    accent: "#4338CA",
    groundHue: null,
    shell: "quiet",
    type: "grotesk",
    keywords: ["usage", "feature", "adoption", "signup", "funnel", "experiment", "retention"],
    material: "periwinkle page, cobalt, a tight grotesk",
  },
  {
    name: "Orchid",
    band: "light",
    accent: "#8E2C7A",
    groundHue: null,
    shell: "deep",
    type: "editorial",
    keywords: ["event", "booking", "reservation", "venue", "guest", "class", "workshop"],
    material: "orchid page, plum, serif headlines",
  },
  {
    name: "Clay",
    band: "mid",
    accent: "#963A1E",
    groundHue: null,
    shell: "quiet",
    type: "humanist",
    keywords: ["craft", "studio", "maker", "production", "batch", "quality", "defect"],
    material: "terracotta page a step deeper, brick red, white cards",
  },
  {
    name: "Lagoon",
    band: "mid",
    accent: "#0E7369",
    groundHue: 60,
    shell: "quiet",
    type: "humanist",
    keywords: ["reorder", "stock", "stockout", "inventory", "supply", "supplier", "warehouse"],
    material: "warm stone page a step deeper, deep teal, a humanist sans",
  },
  {
    name: "Signal",
    band: "mid",
    accent: "#A31F38",
    groundHue: 285,
    shell: "deep",
    type: "grotesk",
    keywords: ["alert", "incident", "risk", "fraud", "security", "outage", "flag"],
    material: "cool grey page a step deeper, crimson, a deep red bar",
  },
  {
    name: "Fjord",
    band: "mid",
    accent: "#1F4E8C",
    groundHue: 220,
    shell: "tint",
    type: "editorial",
    keywords: ["compliance", "audit", "policy", "contract", "legal", "renewal", "approval"],
    material: "steel page a step deeper, navy, serif headlines",
  },
  {
    name: "Lichen",
    band: "mid",
    accent: "#2F5E45",
    groundHue: null,
    shell: "quiet",
    type: "sans",
    keywords: ["field", "survey", "inspection", "site", "maintenance", "asset", "repair"],
    material: "green-grey page a step deeper, pine, white cards",
  },
  {
    name: "Ink",
    band: "dark",
    accent: "#6CB6FF",
    groundHue: 268,
    shell: "quiet",
    type: "grotesk",
    keywords: ["live", "ops", "operations", "realtime", "uptime", "latency", "oncall"],
    material: "blue-black ink, sky blue, a tight grotesk",
  },
  {
    name: "Espresso",
    band: "dark",
    accent: "#E8A33D",
    groundHue: null,
    shell: "tint",
    type: "humanist",
    keywords: ["night", "overnight", "evening", "shift", "late", "bar", "rush"],
    material: "espresso brown-black, amber, a humanist sans",
  },
  {
    name: "Slate",
    band: "dark",
    accent: "#4FD1A5",
    groundHue: 210,
    shell: "quiet",
    type: "sans",
    keywords: ["trading", "market", "price", "pricing", "anomaly", "monitoring", "control"],
    material: "slate blue-grey, mint, a clean sans",
  },
  {
    name: "Aubergine",
    band: "dark",
    accent: "#F07FB0",
    groundHue: null,
    shell: "deep",
    type: "rounded",
    keywords: ["campaign", "launch", "stream", "media", "music", "party", "social"],
    material: "aubergine, pink, rounded type",
  },
];

// State colors per mode, before tokens.ts deepens or lightens them to read on the look's grounds.
export const TONE_SEEDS: Record<Mode, Record<"positive" | "warning" | "negative", string>> = {
  light: { positive: "#2B7038", warning: "#855900", negative: "#B0402C" },
  dark: { positive: "#5CC77A", warning: "#E5B045", negative: "#F5917C" },
};

// A hue per person, company or store. A light look puts white initials on them; a dark look puts
// its own ground on lighter hues.
export const IDENTITY_SEEDS: Record<Mode, readonly string[]> = {
  light: ["#C2410C", "#4F5BD5", "#0F7A7E", "#3D7A1F", "#8A4FB8", "#B4245D", "#8A5D00", "#2563C9"],
  dark: ["#F2955F", "#9AA5F5", "#5CCFD3", "#93D46E", "#C9A2F0", "#F28DB4", "#E8C25A", "#7FB2F5"],
};

// Chart series after the accent, in order; a hue too close to the accent's is skipped.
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
  ],
};

export const WHITE = "#FFFFFF";
export const BLACK = "#000000";
// Text on a light look, and the one filled button; tinted toward the accent by tokens.ts.
export const NEAR_BLACK = "#1C1B1A";
// Text on a dark look: warmer than white, never pure white.
export const NEAR_WHITE = "#ECEAE4";
