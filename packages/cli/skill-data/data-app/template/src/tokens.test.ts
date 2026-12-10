import { describe, expect, it } from "vitest";

import { look } from "./look";
import { LOOKS, SHELLS } from "./looks";
import type { Band, LookSeeds } from "./looks";
import {
  NON_TEXT_CONTRAST,
  TEXT_CONTRAST,
  contrast,
  deriveTokens,
  lightness,
  toOklch,
} from "./tokens";
import type { Tokens } from "./tokens";

// CIE L* points between two neighbouring layers: below this they read as one tint.
const MIN_LAYER_GAP = 3;
const CHART_COUNT = 8;
// A dark page stays a muted color, never black.
const DARK_PAGE_LIGHTNESS = { min: 10, max: 25 };
// Light pages spread round the wheel: no 60-degree arc holds more than this share of them.
const HUE_ARC = 60;
const MAX_ARC_SHARE = 1 / 3;
// A neutral page has no hue to spread.
const TINTED_CHROMA = 0.004;
const MIN_LOOKS_PER_BAND = 4;
// OKLab distance between two pages of one band: below this they read as one tint.
const MIN_PAGE_DISTANCE = 0.005;

type ColorName = {
  [K in keyof Tokens]: Tokens[K] extends string ? K : never;
}[keyof Tokens];

// Every text color the parts draw, on every ground it sits on.
const TEXT_PAIRS: [ColorName, ColorName][] = [
  ["text", "bg"],
  ["text", "surface"],
  ["text", "surfaceSubtle"],
  ["text", "surfaceSunken"],
  ["textSecondary", "bg"],
  ["textSecondary", "surface"],
  ["textSecondary", "surfaceSubtle"],
  ["textSecondary", "surfaceSunken"],
  ["textSecondary", "border"],
  ["onShell", "shell"],
  ["onShellMuted", "shell"],
  ["onMark", "mark"],
  ["onPrimary", "primary"],
  ["onAccent", "accent"],
  ["accent", "bg"],
  ["accent", "surface"],
  ["accent", "surfaceSubtle"],
  ["accent", "surfaceSunken"],
  ["accent", "accentSubtle"],
  ["positive", "positiveSubtle"],
  ["positive", "surface"],
  ["positive", "surfaceSubtle"],
  ["warning", "warningSubtle"],
  ["warning", "surface"],
  ["warning", "surfaceSubtle"],
  ["negative", "negativeSubtle"],
  ["negative", "surface"],
  ["negative", "surfaceSubtle"],
  ["storyInk", "storyPaper"],
  ["storyInkMuted", "storyPaper"],
];

// Marks and outlines that aren't text: 3:1 against what they sit on.
const NON_TEXT_PAIRS: [ColorName, ColorName][] = [
  ["mark", "shell"],
  ["borderStrong", "surface"],
  ["borderStrong", "surfaceSubtle"],
];

// Every way the look's tokens can fail to read, empty when they all do.
function problems(tokens: Tokens): string[] {
  const weakText = TEXT_PAIRS.filter(
    ([foreground, background]) => contrast(tokens[foreground], tokens[background]) < TEXT_CONTRAST,
  ).map(([foreground, background]) => `${foreground} on ${background}`);
  const weakMarks = NON_TEXT_PAIRS.filter(
    ([foreground, background]) =>
      contrast(tokens[foreground], tokens[background]) < NON_TEXT_CONTRAST,
  ).map(([foreground, background]) => `${foreground} on ${background}`);
  const weakGrounds = tokens.storyGrounds
    .filter(
      (ground) =>
        Math.min(contrast(ground.ink, ground.ground), contrast(ground.inkMuted, ground.ground)) <
        TEXT_CONTRAST,
    )
    .map((ground) => `ink on the ${ground.name} story ground`);
  const weakIdentity = tokens.identity
    .filter((hue) => contrast(tokens.onIdentity, hue) < TEXT_CONTRAST)
    .map((hue) => `initials on ${hue}`);
  const weakCharts = tokens.charts
    .filter((color) => contrast(color, tokens.surface) < NON_TEXT_CONTRAST)
    .map((color) => `chart ${color} on surface`);
  const layerPairs: [ColorName, ColorName][] = [
    ["surface", "bg"],
    ["bg", "surfaceSubtle"],
    ["surfaceSubtle", "surfaceSunken"],
  ];
  const layers = layerPairs
    .filter(
      ([first, second]) =>
        Math.abs(lightness(tokens[first]) - lightness(tokens[second])) < MIN_LAYER_GAP,
    )
    .map(([first, second]) => `${first} and ${second} one tint`);
  const series =
    tokens.charts[0] === tokens.accent && new Set(tokens.charts).size === CHART_COUNT
      ? []
      : ["chart series"];
  return [
    ...weakText,
    ...weakMarks,
    ...weakGrounds,
    ...weakIdentity,
    ...weakCharts,
    ...layers,
    ...series,
  ];
}

// Every look with every shell, since a requested look may change the shell alone.
const CATALOGUE: LookSeeds[] = LOOKS.flatMap(({ name, band, accent, groundHue, type }) =>
  SHELLS.map((shell) => ({ name: `${name}, ${shell}`, band, accent, groundHue, shell, type })),
);

const pageOf = (seeds: LookSeeds) => deriveTokens(seeds).bg;

function looksIn(band: Band): LookSeeds[] {
  return LOOKS.filter((entry) => entry.band === band);
}

describe("the look in src/look.ts", () => {
  const tokens = deriveTokens(look);

  it.each(TEXT_PAIRS)("%s reads on %s", (foreground, background) => {
    expect(contrast(tokens[foreground], tokens[background])).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it("draws marks, outlines, charts, initials and story grounds that read", () => {
    expect(problems(tokens)).toEqual([]);
  });
});

describe("the catalogue", () => {
  it("reads in every look, light and dark, with every shell", () => {
    const failing = CATALOGUE.map((seeds) => ({
      look: seeds.name,
      problems: problems(deriveTokens(seeds)),
    })).filter((entry) => entry.problems.length > 0);
    expect(failing).toEqual([]);
  });

  it("names each look once", () => {
    const names = LOOKS.map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("tints no two pages of one band alike", () => {
    const lab = (seeds: LookSeeds) => {
      const { l, c, h } = toOklch(pageOf(seeds));
      const radians = (h * Math.PI) / 180;
      return [l, c * Math.cos(radians), c * Math.sin(radians)];
    };
    const alike = LOOKS.flatMap((first, index) =>
      LOOKS.slice(index + 1)
        .filter((second) => second.band === first.band)
        .filter((second) => {
          const [a, b] = [lab(first), lab(second)];
          return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < MIN_PAGE_DISTANCE;
        })
        .map((second) => `${first.name} and ${second.name}`),
    );
    expect(alike).toEqual([]);
  });

  it("deals from light, mid and dark bands", () => {
    const sizes = (["light", "mid", "dark"] as const).map((band) => looksIn(band).length);
    expect(sizes.filter((size) => size < MIN_LOOKS_PER_BAND)).toEqual([]);
  });

  it("keeps a dark page muted, never black", () => {
    const outside = looksIn("dark")
      .map((seeds) => ({ look: seeds.name, lightness: Math.round(lightness(pageOf(seeds))) }))
      .filter(
        (entry) =>
          entry.lightness < DARK_PAGE_LIGHTNESS.min || entry.lightness > DARK_PAGE_LIGHTNESS.max,
      );
    expect(outside).toEqual([]);
  });

  it("spreads the light pages round the wheel rather than bunching them in one tint", () => {
    const hues = looksIn("light")
      .map((seeds) => toOklch(pageOf(seeds)))
      .filter(({ c }) => c >= TINTED_CHROMA)
      .map(({ h }) => h);
    const crowded = Array.from({ length: 360 / 5 }, (_, step) => step * 5)
      .map((start) => ({
        start,
        count: hues.filter((value) => (value - start + 360) % 360 < HUE_ARC).length,
      }))
      .filter(({ count }) => count / hues.length > MAX_ARC_SHARE);
    expect(crowded).toEqual([]);
  });
});
