import type { MetabaseTheme } from "@metabase/embedding-sdk-react";

import { tokens } from "./tokens";

export const sdkTheme: MetabaseTheme = {
  fontFamily: tokens.fontSans,
  colors: {
    brand: tokens.accent,
    "brand-hover": tokens.accentSubtle,
    "brand-hover-light": tokens.accentHover,
    "text-primary": tokens.text,
    "text-secondary": tokens.textSecondary,
    "text-tertiary": tokens.textSecondary,
    "text-hover": tokens.text,
    background: tokens.surface,
    "background-secondary": tokens.surface,
    border: tokens.border,
    focus: tokens.accentInk,
    positive: tokens.positiveInk,
    negative: tokens.negativeInk,
    charts: [...tokens.charts],
  },
  // A chart takes the ground it sits on, such as a panel's white. Popovers keep `background`.
  components: {
    question: { backgroundColor: "transparent" },
  },
};
