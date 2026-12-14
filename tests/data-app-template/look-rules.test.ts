import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import { checkLook } from "../../packages/cli/skill-data/data-app/template/scripts/look-rules";

const LOOK_TEXT =
  'import type { LookSeeds } from "./kit/palette";\n\nexport const look: LookSeeds = {};\n';

describe("checkLook", () => {
  it("passes Metabase's look", () => {
    expect(checkLook(look, LOOK_TEXT)).toEqual([]);
  });

  it("fails secondary text too pale to read, on the look's line", () => {
    expect(checkLook({ ...look, textSecondary: "#A3AAAF" }, LOOK_TEXT)).toEqual([
      {
        file: "src/look.ts",
        line: 3,
        rule: "look",
        message:
          "Its tokens don't read: textSecondary on bg, textSecondary on surface, textSecondary on surfaceSubtle, onShellMuted on shell, storyInkMuted on storyPaper.",
      },
    ]);
  });
});
