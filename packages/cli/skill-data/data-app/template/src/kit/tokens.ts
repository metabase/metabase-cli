// Metabase's colors and font, as an instance with no whitelabel colors or font shows them.
// `src/kit/theme.ts` builds the SDK theme from `tokens`; the root element spreads `rootTokenStyle`
// and declares `fontFaces`, and CSS modules read `var(--app-*)` and `var(--font-*)`. Never change
// this file.
import type { CSSProperties } from "react";

const FONT = 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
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
  fontDisplay: FONT,
  fontMono: MONO,
  displayWeight: "700",
  displayTracking: "0",
  radiusControl: "8px",
  radiusPanel: "16px",

  bg: "#F9F9FA",
  surface: "#FFFFFF",
  surfaceSubtle: "#F1F1F3",
  surfaceHover: "#F8F8F9",
  border: "#DCDFE0",
  borderStrong: "#828A8F",
  shadowInk: "#1C1B1A",

  // The top bar is the panels' white, its mark the primary's fill.
  shell: "#FFFFFF",
  onShell: "#2F3C45",
  onShellMuted: "#656F76",
  mark: "#3B75A7",
  onMark: "#FFFFFF",

  text: "#2F3C45",
  textSecondary: "#656F76",

  // The one filled button per region; the brand marks the selection and state, nothing else.
  primary: "#3B75A7",
  primaryHover: "#366892",
  onPrimary: "#FFFFFF",
  accent: "#509EE3",
  accentSubtle: "#DCECF9",
  accentHover: "#F3F8FD",
  accentInk: "#386C99",
  accentLine: "#4896DB",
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
  breakout: CHARTS,
  // Hues a category's own name implies (a lime green, a cherry red), muted under the accent.
  hues: {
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
  },
};

type TokenStyle = CSSProperties & Record<`--${string}`, string>;

// Each string token as a CSS variable, its key in kebab case: `--font-*`, `--display-*`,
// and `--radius-*` under their own names, the rest as `--app-*` (`onPrimary` is
// `--app-on-primary`). The mode sets the color scheme, and the look's name stays out.
const OWN_PREFIX = /^(?:font|display|radius)[A-Z]/;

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
