// What every look shares: the seeds src/look.ts holds, Metabase's own look, and the state, identity
// and category hues no look changes. src/kit/tokens.ts derives the tints, hovers and inks from them.

// A font file, as the instance's `application-font-files` setting lists its own.
export interface FontFile {
  src: string;
  fontWeight: number;
  fontFormat: string;
}

// What src/look.ts holds, as `npm run brief` writes it from the instance's whitelabel colors and
// font: Metabase's own wherever the instance sets none.
export interface LookSeeds {
  name: string;
  // The brand, as it is: fills, the selection, a picked item and the first chart series.
  accent: string;
  // The color accent text and thin lines start from: tokens.ts deepens it until it reads.
  accentInk: string;
  // The one filled button and the app's mark, under whichever ink reads on it.
  primary: string;
  // Slate, never black: the primary and secondary text.
  text: string;
  textSecondary: string;
  // The near-white page under white panels.
  page: string;
  // The hairline between panels and table rows.
  border: string;
  // The chart series, in order: the brand, the instance's chart colors, then Metabase's.
  charts: readonly string[];
  // The instance's chart color in each family's slot, Metabase's where it sets none: a story's
  // colors come from one of them (`storyPalette` in tokens.ts).
  families: Readonly<Record<ChartFamily, string>>;
  // The font stack, the instance's font first.
  font: string;
  // The instance's own font files, declared for the whole page under the font's family.
  fontFiles: readonly FontFile[];
}

// Metabase's font, declared from the files Metabase serves it from, so it draws on every page: the
// SDK declares it only once one of its components is on the page.
export const METABASE_FONT = "Lato";
// Relative to the page: in Metabase the app's page is based at the instance's root, and the preview
// relays the path to the instance (vite.config.ts). A Metabase that serves no files there declares
// Lato in the app's page itself, and that rule draws instead.
export const METABASE_FONT_FILES: readonly FontFile[] = [
  { src: "app/fonts/Lato/lato-v16-latin-regular.woff2", fontWeight: 400, fontFormat: "woff2" },
  { src: "app/fonts/Lato/lato-v16-latin-700.woff2", fontWeight: 700, fontFormat: "woff2" },
];
const SYSTEM_FONTS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const FONT_STACK = `${METABASE_FONT}, ${SYSTEM_FONTS}`;
// The family Metabase declares the instance's own font files under.
export const CUSTOM_FONT_FAMILY = "Custom";

// Metabase's chart colors, `accent0` to `accent7`, in its order.
export const METABASE_CHARTS: readonly string[] = [
  "#509EE3",
  "#88BF4D",
  "#A989C5",
  "#EF8C8C",
  "#F9D45C",
  "#F2A86F",
  "#98D9D9",
  "#7172AD",
];

// Metabase's chart color slots, `accent0` to `accent7`, named by the hue each has in Metabase's
// own look. On an instance that sets its own chart colors, a family is that slot's color, whatever
// its hue.
export const CHART_FAMILIES = [
  "blue",
  "green",
  "purple",
  "red",
  "yellow",
  "orange",
  "teal",
  "indigo",
] as const;

export type ChartFamily = (typeof CHART_FAMILIES)[number];

// Each family's color from the chart color in its slot, Metabase's where the slot is unset.
export function familiesOf(slots: readonly (string | null)[]): Record<ChartFamily, string> {
  const [blue, green, purple, red, yellow, orange, teal, indigo] = CHART_FAMILIES.map(
    (_, slot) => slots[slot] ?? METABASE_CHARTS[slot],
  );
  return { blue, green, purple, red, yellow, orange, teal, indigo };
}

// Metabase's own look, as an instance with no whitelabel colors or font shows it. Its brand is 2.9:1
// on white, so its text and the filled button take the brand's deeper shade.
export const METABASE_LOOK: LookSeeds = {
  name: "Metabase",
  accent: "#509EE3",
  accentInk: "#3B75A7",
  primary: "#3B75A7",
  text: "#2F3C45",
  textSecondary: "#656F76",
  page: "#F9F9FA",
  border: "#DCDFE0",
  charts: METABASE_CHARTS,
  families: familiesOf(METABASE_CHARTS),
  font: FONT_STACK,
  fontFiles: [],
};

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
