import type { MetabaseTheme } from "@metabase/embedding-sdk-react";

import { look } from "../look";
import { tokens } from "./tokens";

// A key left out keeps Metabase's own colors, for the mode the preset names. Only a look with a
// brand sets `brand`: any brand, Metabase's blue included, switches the SDK to a ramp mixed from it,
// whose buttons and links are not Metabase's. Left out, `border` keeps Metabase's own gridlines.
// `background-secondary` is set: left out, it copies `background`.
const brand = look.brand === null ? {} : { brand: tokens.accent };

export const sdkTheme: MetabaseTheme = {
  preset: tokens.mode === "dark" ? "dark" : "light",
  fontFamily: tokens.fontSans,
  colors: {
    ...brand,
    "brand-hover-light": tokens.accentHover,
    "text-primary": tokens.text,
    "text-secondary": tokens.textSecondary,
    background: tokens.surface,
    "background-secondary": tokens.bg,
    focus: tokens.focus,
    positive: tokens.positiveInk,
    negative: tokens.negativeInk,
    charts: [...tokens.charts],
  },
};
