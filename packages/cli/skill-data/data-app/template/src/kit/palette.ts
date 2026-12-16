// A font file, as the instance's `application-font-files` setting lists its own.
export interface FontFile {
  src: string;
  fontWeight: number;
  fontFormat: string;
}

// What a Metabase instance's own appearance settings change. Everything else the app draws with is
// Metabase's own, in src/kit/tokens.ts.
export interface Look {
  brand: string | null;
  charts: readonly string[];
  // A breakout's colors while its values fit them: shades of the color a request names where the
  // instance sets no chart colors of its own, else the chart series.
  breakout: readonly string[];
  families: Readonly<Record<string, string>>;
  font: string;
  // The family `fontFiles` are declared under.
  fontFamily: string;
  fontFiles: readonly FontFile[];
}

export const METABASE_FONT = "Lato";
// Relative to the page: in Metabase the app's page is based at the instance's root, and the preview
// relays `app/fonts/` to the instance. A Metabase that serves no files there declares Lato in the
// app's page itself, and that rule draws instead.
export const METABASE_FONT_FILES: readonly FontFile[] = [
  { src: "app/fonts/Lato/lato-v16-latin-regular.woff2", fontWeight: 400, fontFormat: "woff2" },
  { src: "app/fonts/Lato/lato-v16-latin-700.woff2", fontWeight: 700, fontFormat: "woff2" },
];
const SYSTEM_FONTS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const FONT_STACK = `${METABASE_FONT}, ${SYSTEM_FONTS}`;
// The family Metabase declares the instance's own font files under.
export const CUSTOM_FONT_FAMILY = "Custom";

export const WHITE = "#FFFFFF";
export const NEAR_BLACK = "#1C1B1A";
export const BLACK = "#000000";
export const BROWN = "#401000";

export const METABASE_BRAND = "#509EE3";
export const METABASE_CHARTS: readonly string[] = [
  METABASE_BRAND,
  "#88BF4D",
  "#A989C5",
  "#EF8C8C",
  "#F9D45C",
  "#F2A86F",
  "#98D9D9",
  "#7172AD",
];

export const CATEGORY_SEEDS = {
  red: "#C2504A",
  orange: "#D07A3A",
  amber: "#B48B2C",
  yellow: "#A39233",
  green: "#5E9A55",
  teal: "#3E9A93",
  blue: "#4A7FBF",
  purple: "#8466B5",
  pink: "#C2608F",
  brown: "#8A5A3B",
  tan: "#A98C6B",
  grey: "#8A8F98",
} as const;

export type HueName = keyof typeof CATEGORY_SEEDS;
