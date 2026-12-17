// Metabase's own look: its brand, text, ground and chart colors and its font. src/kit/tokens.ts
// derives the rest.
import type { LookSeeds } from "./kit/palette";

export const look: LookSeeds = {
  name: "Metabase",
  accent: "#509EE3",
  accentInk: "#3B75A7",
  primary: "#3B75A7",
  text: "#2F3C45",
  textSecondary: "#656F76",
  page: "#F9F9FA",
  border: "#DCDFE0",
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
  font: 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif',
  fontFiles: [],
};
