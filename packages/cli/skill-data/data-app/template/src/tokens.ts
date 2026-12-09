// Every color and font of the app lives here, once. `src/theme.ts` builds the SDK theme from
// `tokens`; the root element spreads `rootTokenStyle`, and CSS modules read `var(--app-*)`.
export const tokens = {
  fontSans:
    'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  fontDisplay: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontMono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  radiusControl: "8px",
  radiusPanel: "16px",

  bg: "#F4F3F1", // warm grey frame and wells
  surface: "#FFFFFF", // panels, the selected list row
  surfaceSubtle: "#EFEEEB", // headline tiles, list wells, inactive controls
  surfaceHover: "#F8F7F5",
  border: "#E6E4E0",
  borderStrong: "#8A867F", // input outlines, 3.3:1

  text: "#1C1B1A",
  textSecondary: "#67645E",

  primary: "#1C1B1A", // the one filled button per region
  onPrimary: "#FFFFFF",
  accent: "#2F6FDB", // the selected tab, focus, chart series 1
  accentStrong: "#2560C2", // links and accent text, 5.1:1 or more on every surface
  accentSubtle: "#E6EEFC", // selected tab and row tint, with `text` on it
  accentSubtleLight: "#F3F6FD",

  positive: "#2E7A3C",
  negative: "#B8432F",
  warning: "#8F6500",

  charts: ["#2F6FDB", "#D46F26", "#17917F", "#D6455D", "#8661C9", "#B08712", "#2B8FC4", "#6F8A2E"],
};

export const rootTokenStyle = {
  "--font-sans": tokens.fontSans,
  "--font-display": tokens.fontDisplay,
  "--font-mono": tokens.fontMono,
  "--radius-control": tokens.radiusControl,
  "--radius-panel": tokens.radiusPanel,
  "--app-bg": tokens.bg,
  "--app-surface": tokens.surface,
  "--app-surface-subtle": tokens.surfaceSubtle,
  "--app-surface-hover": tokens.surfaceHover,
  "--app-border": tokens.border,
  "--app-border-strong": tokens.borderStrong,
  "--app-text": tokens.text,
  "--app-text-secondary": tokens.textSecondary,
  "--app-primary": tokens.primary,
  "--app-on-primary": tokens.onPrimary,
  "--app-accent": tokens.accent,
  "--app-accent-strong": tokens.accentStrong,
  "--app-accent-subtle": tokens.accentSubtle,
  "--app-positive": tokens.positive,
  "--app-negative": tokens.negative,
  "--app-warning": tokens.warning,
};
