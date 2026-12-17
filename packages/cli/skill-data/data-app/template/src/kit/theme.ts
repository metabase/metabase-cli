import type { MetabaseTheme } from "@metabase/embedding-sdk-react";

import { tokens } from "./tokens";

// A key left out keeps Metabase's own colors, for the mode the preset names. Any `brand`, Metabase's
// blue included, switches the SDK to a ramp mixed from it, whose buttons and links are not
// Metabase's, and `border` left out keeps Metabase's own gridlines. `background-secondary` is set:
// left out, it copies `background`.
export const sdkTheme: MetabaseTheme = {
  preset: tokens.mode === "dark" ? "dark" : "light",
  fontFamily: tokens.fontSans,
  colors: {
    "brand-hover-light": tokens.accentHover,
    "text-primary": tokens.text,
    "text-secondary": tokens.textSecondary,
    background: tokens.surface,
    "background-secondary": tokens.bg,
    focus: tokens.accentInk,
    positive: tokens.positiveInk,
    negative: tokens.negativeInk,
    charts: [...tokens.charts],
  },
};
