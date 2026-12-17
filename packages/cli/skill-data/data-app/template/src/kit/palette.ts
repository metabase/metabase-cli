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
  font: string;
  // The family `fontFiles` are declared under.
  fontFamily: string;
  fontFiles: readonly FontFile[];
}

export const METABASE_FONT = "Lato";
// Relative to the page: in Metabase the app's page is based at the instance's root, and the preview
// relays `app/fonts/` to the instance (vite.config.ts). A Metabase that serves no files there
// declares Lato in the app's page itself, and that rule draws instead.
export const METABASE_FONT_FILES: readonly FontFile[] = [
  { src: "app/fonts/Lato/lato-v16-latin-regular.woff2", fontWeight: 400, fontFormat: "woff2" },
  { src: "app/fonts/Lato/lato-v16-latin-700.woff2", fontWeight: 700, fontFormat: "woff2" },
];
const SYSTEM_FONTS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const FONT_STACK = `${METABASE_FONT}, ${SYSTEM_FONTS}`;
// The family Metabase declares the instance's own font files under.
export const CUSTOM_FONT_FAMILY = "Custom";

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
