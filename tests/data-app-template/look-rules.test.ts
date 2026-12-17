import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import { checkLook } from "../../packages/cli/skill-data/data-app/template/scripts/look-rules";
import {
  lookFromInstance,
  readInstanceLook,
} from "../../packages/cli/skill-data/data-app/template/scripts/instance-look";

const LOOK_TEXT =
  'import type { LookSeeds } from "./kit/palette";\n\nexport const look: LookSeeds = {};\n';
const GREEN_BRIEF = 'Instance: {"application-colors":{"brand":"#1A6B54"}}\n';

describe("checkLook", () => {
  it("passes Metabase's look for a brief read from an instance with none, or with no Instance line", () => {
    expect([
      checkLook(look, LOOK_TEXT, "Instance: none\n"),
      checkLook(look, LOOK_TEXT, null),
    ]).toEqual([[], []]);
  });

  it("passes the look a requested brand gives, read back from the Brand line", () => {
    const violet = lookFromInstance(readInstanceLook("none"), "#7C3AED");
    expect(checkLook(violet, LOOK_TEXT, "Instance: none\nBrand: #7C3AED\n")).toEqual([]);
  });

  it("fails a look that differs from the one the instance gives, on the look's line", () => {
    expect([
      checkLook({ ...look, accent: "#E8A33D" }, LOOK_TEXT, "Instance: none\n"),
      checkLook(look, LOOK_TEXT, GREEN_BRIEF),
    ]).toEqual([
      [
        {
          file: "src/look.ts",
          line: 3,
          rule: "look",
          message: "It isn't the look the instance gives: accent changed.",
        },
      ],
      [
        {
          file: "src/look.ts",
          line: 3,
          rule: "look",
          message:
            "It isn't the look the instance gives: name, accent, accentInk, primary, charts, breakout changed.",
        },
      ],
    ]);
  });

  it("fails an Instance line that isn't a read", () => {
    expect(checkLook(look, LOOK_TEXT, 'Instance: {"application-colors":"green"}\n')).toEqual([
      {
        file: "src/look.ts",
        line: 3,
        rule: "look",
        message:
          "BRIEF.md's Instance or Brand line isn't what `npm run brief` wrote: application-colors is \"green\", not an object of colors.",
      },
    ]);
  });
});
