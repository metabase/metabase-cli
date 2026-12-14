// What every look shares: the seeds src/look.ts holds, Metabase's own look, and the state, identity
// and category hues no look changes. src/kit/tokens.ts derives the tints, hovers and inks from them,
// and `npm run check:design` checks that every text color reads on its ground.

// What src/look.ts holds: Metabase's colors and font, as an instance with no whitelabel colors
// or font shows them.
export interface LookSeeds {
  name: string;
  // Metabase's brand: fills, the selected tab's underline, focus and the first chart series. It is
  // 2.9:1 on white, so never text.
  accent: string;
  // The brand deepened for text and the filled button under a white label: links, focus outlines.
  accentInk: string;
  // Slate, never black: the primary and secondary text.
  text: string;
  textSecondary: string;
  // The near-white page under white panels.
  page: string;
  // The hairline between panels and table rows.
  border: string;
  // Metabase's chart series, in its order.
  charts: readonly string[];
  // The font stack: Metabase's Lato, which the SDK loads, over system fonts. No font file.
  font: string;
}

// State fills, for small marks only (a dot, a chip's edge, an inline bar), never a chart's series:
// an amber warning, then the negative, then the positive, each a tenth of OKLCH lightness from the
// next, so the three part without hue. tokens.ts moves each only as far as a mark needs to show on
// the grounds, and derives the ink its text takes.
export const TONE_SEEDS: Record<"positive" | "warning" | "negative", string> = {
  positive: "#0C5823",
  warning: "#B47800",
  negative: "#B82A24",
};

// A hue per person, company or office, under white initials.
export const IDENTITY_SEEDS: readonly string[] = [
  "#C2410C",
  "#4F5BD5",
  "#0F7A7E",
  "#3D7A1F",
  "#8A4FB8",
  "#B4245D",
  "#8A5D00",
  "#2563C9",
];

// Hues a category's own name implies (a lime green, a cherry red), muted under the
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
// The ink of shadows, and the end a color deepens toward until it reads.
export const NEAR_BLACK = "#1C1B1A";
