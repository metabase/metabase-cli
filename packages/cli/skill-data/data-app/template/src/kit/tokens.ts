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
  radiusControl: "8px",

  bg: "#F9F9FA",
  surface: "#FFFFFF",
  surfaceSubtle: "#F1F1F3",
  border: "#DCDFE0",

  text: "#2F3C45",
  textSecondary: "#656F76",

  accent: "#509EE3",
  accentSubtle: "#DCECF9",
  accentHover: "#F3F8FD",
  accentInk: "#386C99",
  // The SDK's focus ring: Metabase's input-focus blue. It reads 4.2:1 on the selected tint, under
  // text's 4.5:1, so text keeps the accent ink.
  focus: "#1871BF",

  positiveInk: "#0C5823",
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
