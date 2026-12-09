import type { MetabaseTheme } from "@metabase/embedding-sdk-react";

import { tokens } from "./tokens";

export const sdkTheme: MetabaseTheme = {
  fontFamily: tokens.fontSans,
  colors: {
    brand: tokens.accent,
    "brand-hover": tokens.accentSubtle,
    "brand-hover-light": tokens.accentSubtleLight,
    "text-primary": tokens.text,
    "text-secondary": tokens.textSecondary,
    "text-tertiary": tokens.textSecondary,
    "text-hover": tokens.text,
    background: tokens.surface,
    "background-secondary": tokens.surface,
    border: tokens.border,
    focus: tokens.accentStrong,
    positive: tokens.positive,
    negative: tokens.negative,
    charts: [...tokens.charts],
  },
};
