// A font file, as the instance's `application-font-files` setting lists its own.
export interface FontFile {
  src: string;
  fontWeight: number;
  fontFormat: string;
}

export interface LookSeeds {
  name: string;
  accent: string;
  // The color accent text and thin lines start from: tokens.ts deepens it until it reads.
  accentInk: string;
  primary: string;
  text: string;
  textSecondary: string;
  page: string;
  border: string;
  charts: readonly string[];
  // A breakout's colors while its values fit them: shades of the color the request names where the
  // instance sets no chart colors of its own, else the chart series. A longer breakout takes the
  // chart series.
  breakout: readonly string[];
  font: string;
  fontFiles: readonly FontFile[];
}

export const METABASE_FONT = "Lato";
// Relative to the page: in Metabase the app's page is based at the instance's root, and the SDK's
// dev server relays `app/` to the instance. A Metabase that serves no files there declares Lato in
// the app's page itself, and that rule draws instead.
export const METABASE_FONT_FILES: readonly FontFile[] = [
  { src: "app/fonts/Lato/lato-v16-latin-regular.woff2", fontWeight: 400, fontFormat: "woff2" },
  { src: "app/fonts/Lato/lato-v16-latin-700.woff2", fontWeight: 700, fontFormat: "woff2" },
];
const SYSTEM_FONTS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const FONT_STACK = `${METABASE_FONT}, ${SYSTEM_FONTS}`;
// The family Metabase declares the instance's own font files under.
export const CUSTOM_FONT_FAMILY = "Custom";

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

// Metabase's brand is 2.9:1 on white, so its text and the filled button take its deeper shade.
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
  breakout: METABASE_CHARTS,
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

export const WHITE = "#FFFFFF";
export const BLACK = "#000000";
export const NEAR_BLACK = "#1C1B1A";
