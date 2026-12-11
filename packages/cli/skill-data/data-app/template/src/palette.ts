// What every look shares: the seeds src/look.ts holds, and the state, identity and category hues
// no look changes. The agent composes its own seeds in src/look.ts; src/tokens.ts derives the
// grounds, every text level, tint, chart color and story ground from them, and
// `src/tokens.test.ts` checks that they read and that no ground is cream.

// A light or mid ground carries dark text; a dark one carries light text. A white band lays white
// cards on a white page and tints only the fills inside them, the selected row and a tinted bar:
// the internal app's ground.
export const BANDS = ["light", "mid", "dark", "white"] as const;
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
// a light or mid one leaning warm reads as cream, the reflexive AI ground, and fails the tests.
export const GROUNDS = ["warm", "cool", "neutral"] as const;
export type GroundTone = (typeof GROUNDS)[number];

// What src/look.ts holds: the seeds of one look, composed for the app.
export interface LookSeeds {
  // The look's own name, which BRIEF.md's Look line repeats, or the brand's for a requested look.
  name: string;
  band: Band;
  ground: GroundTone;
  // Vivid, at its own saturation: buttons, fills, the selection and the first chart series.
  // tokens.ts derives a darker accent ink for accent text.
  accent: string;
  // A hue that contrasts with the accent's: the second chart series, the series after it in its
  // shades, and the story grounds.
  second: string;
  shell: Shell;
  type: TypeName;
}

// State fills per mode, for small marks only (a dot, a chip's edge, an inline bar), never a chart's
// series: an amber warning, then the negative, then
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

export const WHITE = "#FFFFFF";
export const BLACK = "#000000";
// Text on a light look, tinted toward the accent by tokens.ts, and the ink of its shadows.
export const NEAR_BLACK = "#1C1B1A";
// Text on a dark look: warmer than white, never pure white.
export const NEAR_WHITE = "#ECEAE4";
