import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  familyPalette,
  storyPalette,
} from "../../packages/cli/skill-data/data-app/template/src/kit/story";
import type { StoryPalette } from "../../packages/cli/skill-data/data-app/template/src/kit/story";
import { contrast } from "../../packages/cli/skill-data/data-app/template/src/kit/color";
import { reads } from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";

const MARK_CONTRAST = 3;
// Chart colors from very pale to very deep, so every walk meets both ends.
const ODD_FAMILIES = {
  pale: "#FFF3B0",
  forest: "#0B2E13",
  magenta: "#FF00FF",
  cyan: "#00FFFF",
  grey: "#7F7F7F",
  orange: "#FF6A00",
  pine: "#00635D",
  night: "#1A1A2E",
};
const PALETTES = [look.families, ODD_FAMILIES].flatMap((families) =>
  Object.keys(families).map((family) => familyPalette(family, families)),
);

function problems({ family, paper, ramp, deep }: StoryPalette): string[] {
  return [paper, ...ramp, deep].flatMap((surface) => {
    const texts = (["ink", "inkMuted", "accent"] as const).filter(
      (key) => !reads(surface[key], surface.ground),
    );
    const marks = contrast(surface.mark, surface.ground) < MARK_CONTRAST ? ["mark"] : [];
    return [...texts, ...marks].map((key) => `${family} ${key} on ${surface.ground}`);
  });
}

describe("storyPalette", () => {
  it("derives a family's grounds, their inks and its chart shades from its color", () => {
    const teal = storyPalette("teal");
    expect({ ...teal, ramp: teal.ramp.map((surface) => surface.ground) }).toEqual({
      family: "teal",
      seed: "#98D9D9",
      paper: {
        ground: "#F3F7F7",
        ink: "#2F3C45",
        inkMuted: "#667077",
        accent: "#387979",
        mark: "#559696",
      },
      ramp: ["#F3F7F7", "#E5EEEE", "#D7E4E4", "#C9DBDB", "#BBD1D1"],
      deep: {
        ground: "#003333",
        ink: "#FFFFFF",
        inkMuted: "#8CA3A3",
        accent: "#98D9D9",
        mark: "#98D9D9",
      },
      series: ["#387979", "#0F5050", "#5E9F9F", "#003535", "#77B8B8", "#246565", "#4A8B8B"],
      ordered: ["#ABE0E0", "#72B3B3", "#478888", "#1E5F5F", "#003737"],
    });
  });

  it("reads on every ground of every family: text, muted text and accent by both floors, the mark at 3:1", () => {
    expect(PALETTES.flatMap(problems)).toEqual([]);
  });

  it("gives every family seven different series shades", () => {
    expect(PALETTES.filter((palette) => new Set(palette.series).size !== 7)).toEqual([]);
  });

  it("refuses a family the look doesn't have, naming the ones it does", () => {
    expect(() => familyPalette("blue", ODD_FAMILIES)).toThrow(
      'The look has no family "blue": pick one of pale, forest, magenta, cyan, grey, orange, pine, night.',
    );
  });
});
