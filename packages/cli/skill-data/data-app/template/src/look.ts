// The app's own look: seeds you compose for this app (`data-app-ui`, references/visual-design.md,
// section 2), as `#RRGGBB`, never picked from a list. src/tokens.ts derives every other color from
// them, `npm run test:unit` checks that they read and that no ground is cream, and BRIEF.md's Look
// line names the look and says why. These starter seeds are the category default: replace them.
import type { LookSeeds } from "./palette";

export const look: LookSeeds = {
  name: "starter",
  band: "light",
  ground: "cool",
  accent: "#1C7ED6",
  second: "#F59F00",
  shell: "quiet",
  type: "sans",
};
