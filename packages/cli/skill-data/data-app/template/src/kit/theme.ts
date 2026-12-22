import type { MetabaseTheme } from "@metabase/embedding-sdk-react";

import { tokens } from "./tokens";

// No `brand`: any brand, Metabase's own blue included, switches the SDK to a ramp mixed from it, whose
// buttons and links are not Metabase's. No `border` either, so the gridlines stay Metabase's own.
export const sdkTheme: MetabaseTheme = {
  fontFamily: tokens.fontSans,
  colors: {
    "brand-hover": tokens.accentSubtle,
    "brand-hover-light": tokens.accentHover,
    "text-primary": tokens.text,
    "text-secondary": tokens.textSecondary,
    "text-tertiary": tokens.textSecondary,
    "text-hover": tokens.text,
    background: tokens.surface,
    "background-secondary": tokens.surface,
    focus: tokens.focus,
    positive: tokens.positiveInk,
    negative: tokens.negativeInk,
    charts: [...tokens.charts],
  },
};
