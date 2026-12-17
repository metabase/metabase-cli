import type { CSSProperties } from "react";

const FONT = 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif';
const CHARTS = [
  "#509EE3",
  "#88BF4D",
  "#A989C5",
  "#EF8C8C",
  "#F9D45C",
  "#F2A86F",
  "#98D9D9",
  "#7172AD",
];

export const tokens = {
  mode: "light",

  fontSans: FONT,
  fontDisplay: FONT,
  radiusControl: "8px",

  bg: "#F9F9FA",
  surface: "#FFFFFF",
  surfaceSubtle: "#F2F2F3",
  surfaceHover: "#F8F8F9",
  border: "#DCDFE0",
  borderStrong: "#828A8F",
  shadowInk: "#1C1B1A",

  // The app's mark takes the primary's fill.
  mark: "#3B75A7",
  onMark: "#FFFFFF",

  text: "#2F3C45",
  textSecondary: "#656F76",

  primary: "#3B75A7",
  onPrimary: "#FFFFFF",
  accent: "#509EE3",
  accentSubtle: "#DCECF9",
  accentHover: "#F3F8FD",
  accentInk: "#386C99",
  // The SDK's focus ring: Metabase's input-focus blue. It reads 4.2:1 on the selected tint, under
  // text's 4.5:1, so text keeps the accent ink.
  focus: "#1871BF",
  onAccent: "#1C1B1A",

  positive: "#0C5823",
  positiveSubtle: "#D8E4DC",
  positiveInk: "#0C5823",
  warning: "#B47800",
  warningSubtle: "#F3E9D6",
  warningInk: "#8B5F07",
  negative: "#B82A24",
  negativeSubtle: "#F4DDDC",
  negativeInk: "#B82A24",

  charts: CHARTS,
};

type TokenStyle = CSSProperties & Record<`--${string}`, string>;

const OWN_PREFIX = /^(?:font|radius)[A-Z]/;

function rootStyle(): TokenStyle {
  const style: TokenStyle = { colorScheme: tokens.mode };
  for (const [key, value] of Object.entries(tokens)) {
    if (typeof value === "string" && key !== "mode") {
      const name = key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      style[`--${OWN_PREFIX.test(key) ? "" : "app-"}${name}`] = value;
    }
  }
  return style;
}

export const rootTokenStyle = rootStyle();

// Relative to the page: in Metabase the app's page is based at the instance's root. The dev preview
// loads them only where the SDK's dev server relays `app/` to the instance.
const LATO_FILES = [
  { weight: 400, src: "app/fonts/Lato/lato-v16-latin-regular.woff2" },
  { weight: 700, src: "app/fonts/Lato/lato-v16-latin-700.woff2" },
];

export const fontFaces = LATO_FILES.map(
  ({ weight, src }) =>
    `@font-face { font-family: "Lato"; src: url(${JSON.stringify(src)}) format("woff2"); font-weight: ${weight}; font-style: normal; font-display: swap; }`,
).join("\n");
