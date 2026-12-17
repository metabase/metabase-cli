// Written by `npm run brief` from the instance's whitelabel colors and font, as BRIEF.md's
// Instance line keeps them, with Metabase's own wherever the instance sets none. Never edit it:
// src/kit/tokens.ts derives the rest.
import type { Look } from "./kit/palette";

export const look = {
  brand: null,
  charts: ["#509EE3", "#88BF4D", "#A989C5", "#EF8C8C", "#F9D45C", "#F2A86F", "#98D9D9", "#7172AD"],
  breakout: [
    "#509EE3",
    "#88BF4D",
    "#A989C5",
    "#EF8C8C",
    "#F9D45C",
    "#F2A86F",
    "#98D9D9",
    "#7172AD",
  ],
  families: {
    blue: "#509EE3",
    green: "#88BF4D",
    purple: "#A989C5",
    red: "#EF8C8C",
    yellow: "#F9D45C",
    orange: "#F2A86F",
    teal: "#98D9D9",
    indigo: "#7172AD",
  },
  font: 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif',
  fontFamily: "Lato",
  fontFiles: [],
} as const satisfies Look;
