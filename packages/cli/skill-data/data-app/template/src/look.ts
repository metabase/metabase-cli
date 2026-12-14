// The app's own look: seeds you compose for this app (`data-app-ui`, references/visual-design.md,
// section 2), as `#RRGGBB`, never picked from a list. src/kit/tokens.ts derives every other color from
// them, `npm run check:design` checks that they read and that no ground is cream, and BRIEF.md's Look
// line names the look and says why. These starter seeds are the category default: replace them.
import type { LookSeeds } from "./kit/palette";

export const look: LookSeeds = {
  name: "starter",
  band: "light",
  ground: "neutral",
  accent: "#2F6FD0",
  second: "#E39A1C",
  shell: "quiet",
  type: "sans",
};
