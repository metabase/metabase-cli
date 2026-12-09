// Every color and font of the app lives here, once. `src/theme.ts` builds the SDK theme from
// `tokens`; the root element spreads `rootTokenStyle`, and CSS modules read `var(--app-*)`.
// `src/tokens.test.ts` checks the contrast of every pair the components draw: run it after a change.

// The subject's accent: the app's mark, the selected tab, focus, info pills and chart series 1.
// Take it from the subject (a boba shop's taro, a bank's navy) or the user's brand, and change the
// three together: `accent` dark enough for text on `surfaceSubtle`, `accentSubtle` a light tint of it.
const subject = {
  accent: "#2563C9",
  accentSubtle: "#E6EEFC",
  onAccent: "#FFFFFF",
};

export const tokens = {
  fontSans:
    'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  fontDisplay: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontMono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  radiusControl: "8px",
  radiusPanel: "16px",

  // Two layers, never one tint: a white page and the cards on it, grey wells under lists and tiles.
  bg: "#FFFFFF",
  surface: "#FFFFFF",
  surfaceSubtle: "#EFEEEB",
  surfaceHover: "#F8F7F5",
  border: "#E6E4E0",
  borderStrong: "#8A867F", // input outlines, 3:1 or more

  // The rail or the top bar. It may take a subject color, with `onShell` text that reads on it.
  shell: "#EFEEEB",
  onShell: "#1C1B1A",
  onShellMuted: "#67645E",

  text: "#1C1B1A",
  textSecondary: "#67645E",

  primary: "#1C1B1A", // the one filled button per region
  onPrimary: "#FFFFFF",
  ...subject,

  // State: pills, deltas and status dots, each with a tint to sit on.
  positive: "#2B7038",
  positiveSubtle: "#E3F1E5",
  warning: "#8A5D00",
  warningSubtle: "#F8EDD3",
  negative: "#B0402C",
  negativeSubtle: "#FBE6E1",

  // A hue per person, company or store, under white initials.
  identity: [
    "#C2410C",
    "#4F5BD5",
    "#0F7A7E",
    "#3D7A1F",
    "#8A4FB8",
    "#B4245D",
    "#8A5D00",
    "#2563C9",
  ],

  charts: [
    subject.accent,
    "#D46F26",
    "#17917F",
    "#D6455D",
    "#8661C9",
    "#B08712",
    "#2B8FC4",
    "#6F8A2E",
  ],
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
  "--app-shell": tokens.shell,
  "--app-on-shell": tokens.onShell,
  "--app-on-shell-muted": tokens.onShellMuted,
  "--app-text": tokens.text,
  "--app-text-secondary": tokens.textSecondary,
  "--app-primary": tokens.primary,
  "--app-on-primary": tokens.onPrimary,
  "--app-accent": tokens.accent,
  "--app-accent-subtle": tokens.accentSubtle,
  "--app-on-accent": tokens.onAccent,
  "--app-positive": tokens.positive,
  "--app-positive-subtle": tokens.positiveSubtle,
  "--app-warning": tokens.warning,
  "--app-warning-subtle": tokens.warningSubtle,
  "--app-negative": tokens.negative,
  "--app-negative-subtle": tokens.negativeSubtle,
};
