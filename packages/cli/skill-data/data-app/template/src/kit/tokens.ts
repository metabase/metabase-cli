// Metabase's colors and font, as an instance with no whitelabel colors or font shows them.
// `src/kit/theme.ts` builds the SDK theme from `tokens`; the root element spreads `rootTokenStyle`
// and declares `fontFaces`, and CSS modules read `var(--app-*)` and `var(--font-*)`. Never change
// this file.
import type { CSSProperties } from "react";

const FONT = 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif';
// Metabase's chart colors, `accent0` to `accent7`, in its order.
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
  look: "Metabase",
  mode: "light",

  fontSans: FONT,
  radiusControl: "8px",

  bg: "#F9F9FA",
  surface: "#FFFFFF",
  surfaceSubtle: "#F1F1F3",
  border: "#DCDFE0",

  text: "#2F3C45",
  textSecondary: "#656F76",

  // The brand marks the selection and state, nothing else.
  accent: "#509EE3",
  accentSubtle: "#DCECF9",
  accentHover: "#F3F8FD",
  accentInk: "#386C99",

  positiveInk: "#0C5823",
  negativeInk: "#B82A24",

  charts: CHARTS,
};

type TokenStyle = CSSProperties & Record<`--${string}`, string>;

// Each string token as a CSS variable, its key in kebab case: `--font-*` and `--radius-*` under
// their own names, the rest as `--app-*` (`accentInk` is `--app-accent-ink`). The mode sets the
// color scheme, and the look's name stays out.
const OWN_PREFIX = /^(?:font|radius)[A-Z]/;

function rootStyle(): TokenStyle {
  const style: TokenStyle = { colorScheme: tokens.mode };
  for (const [key, value] of Object.entries(tokens)) {
    if (typeof value === "string" && key !== "look" && key !== "mode") {
      const name = key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      style[`--${OWN_PREFIX.test(key) ? "" : "app-"}${name}`] = value;
    }
  }
  return style;
}

export const rootTokenStyle = rootStyle();

// Lato, from the files Metabase serves it from, so it draws on every page: the SDK declares it
// only once one of its components is on the page. Relative to the page: in Metabase the app's page
// is based at the instance's root, and the preview relays the path to the instance
// (vite.config.ts).
const LATO_FILES = [
  { weight: 400, src: "app/fonts/Lato/lato-v16-latin-regular.woff2" },
  { weight: 700, src: "app/fonts/Lato/lato-v16-latin-700.woff2" },
];

export const fontFaces = LATO_FILES.map(
  ({ weight, src }) =>
    `@font-face { font-family: "Lato"; src: url("${src}") format("woff2"); font-weight: ${weight}; font-style: normal; font-display: swap; }`,
).join("\n");
