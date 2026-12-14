// The app's look: Metabase's own colors and font, as an instance with no whitelabel colors or font
// shows them (`data-app-ui`, references/visual-design.md, section 2). Keep it. src/kit/tokens.ts
// derives every other color from these, and `npm run check:design` checks that they read.
import type { LookSeeds } from "./kit/palette";

export const look: LookSeeds = {
  name: "Metabase",
  accent: "#509EE3",
  accentInk: "#3B75A7",
  text: "#2F3C45",
  textSecondary: "#656F76",
  page: "#F9F9FA",
  border: "#DCDFE0",
  charts: ["#509EE3", "#88BF4D", "#A989C5", "#EF8C8C", "#F9D45C", "#F2A86F", "#98D9D9", "#7172AD"],
  font: 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif',
};
