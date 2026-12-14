import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import { checkLook } from "../../packages/cli/skill-data/data-app/template/scripts/look-rules";

const LOOK_TEXT =
  'import type { LookSeeds } from "../../packages/cli/skill-data/data-app/template/scripts/palette";\n\nexport const look: LookSeeds = {};\n';

describe("checkLook", () => {
  it("passes the starter look", () => {
    expect(checkLook(look, LOOK_TEXT)).toEqual([]);
  });

  it("fails a stock accent and a muddy second on the look's line", () => {
    expect(checkLook({ ...look, accent: "#228BE6", second: "#8A8073" }, LOOK_TEXT)).toEqual([
      {
        file: "src/look.ts",
        line: 3,
        rule: "look",
        message: "A seed copied from a stock palette: #228BE6.",
      },
      { file: "src/look.ts", line: 3, rule: "look", message: "A muddy mid-tone seed: #8A8073." },
    ]);
  });
});
