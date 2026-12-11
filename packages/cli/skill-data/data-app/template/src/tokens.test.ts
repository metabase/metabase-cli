import { describe, expect, it } from "vitest";

import { look } from "./look";
import { LOOKS, SHELLS } from "./looks";
import type { Band, LookSeeds } from "./looks";
import {
  GROUND_CHROMA,
  NON_TEXT_CONTRAST,
  TEXT_CONTRAST,
  contrast,
  deriveTokens,
  lightness,
  toOklch,
} from "./tokens";
import type { Tokens } from "./tokens";

// CIE L* points between a card and what it sits on: below this they read as one layer.
const MIN_LAYER_GAP = 3;
const CHART_COUNT = 8;
// A dark page stays a muted color, never black.
const DARK_PAGE_LIGHTNESS = { min: 10, max: 25 };
// No light ground darker than Metabase's own data app demos.
const LIGHT_GROUND_MIN_L = 0.94;
// A ground leans warm or cool, never takes the accent's color: OKLCH chroma, with rounding slack.
const MAX_GROUND_CHROMA = 0.007;
// The accent keeps its seed's saturation: the demos' accents sit at OKLCH chroma 0.12 to 0.18, and
// a cyan or teal that still reads on white peaks near 0.11.
const MIN_ACCENT_CHROMA = 0.1;
// Light accents spread round the wheel: no 60-degree arc holds more than this share of them.
const HUE_ARC = 60;
const MAX_ARC_SHARE = 1 / 3;
const MIN_LOOKS_PER_BAND = 4;
// Impeccable's `cream-palette` rule flags a page as the reflexive AI beige when its blue channel is
// at least 209, its green sits between blue and red, and red exceeds blue by 6 or more. Its engine
// ships compiled, so these are the bounds that reproduce its verdict on every 8-bit ground probed.
const CREAM = { minBlue: 209, minWarmth: 6 };
// The warning fill reads as amber, never ochre or brown: its OKLCH hue and a floor on its chroma.
const AMBER = { minHue: 65, maxHue: 85, minChroma: 0.12 };
// OKLCH lightness between any two state fills, so they part in a grey print and without hue.
const MIN_TONE_LIGHTNESS_GAP = 0.1;
// OKLab distance between any two state fills as a deuteranope sees them.
const MIN_DEUTERANOPIA_GAP = 0.1;
// Machado, Oliveira and Fernandes (2009), deuteranopia at severity 1, on linear sRGB.
const DEUTERANOPIA = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
] as const;
const TONES = ["positive", "warning", "negative"] as const;

type ColorName = {
  [K in keyof Tokens]: Tokens[K] extends string ? K : never;
}[keyof Tokens];

// Every text color the parts draw, on every ground it sits on.
const TEXT_PAIRS: [ColorName, ColorName][] = [
  ["text", "bg"],
  ["text", "surface"],
  ["text", "surfaceSubtle"],
  ["textSecondary", "bg"],
  ["textSecondary", "surface"],
  ["textSecondary", "surfaceSubtle"],
  ["textSecondary", "border"],
  ["onShell", "shell"],
  ["onShellMuted", "shell"],
  ["onMark", "mark"],
  ["onPrimary", "primary"],
  ["onAccent", "accent"],
  ["accentInk", "bg"],
  ["accentInk", "surface"],
  ["accentInk", "surfaceSubtle"],
  ["accentInk", "accentSubtle"],
  ["positiveInk", "positiveSubtle"],
  ["positiveInk", "bg"],
  ["positiveInk", "surface"],
  ["positiveInk", "surfaceSubtle"],
  ["warningInk", "warningSubtle"],
  ["warningInk", "bg"],
  ["warningInk", "surface"],
  ["warningInk", "surfaceSubtle"],
  ["negativeInk", "negativeSubtle"],
  ["negativeInk", "bg"],
  ["negativeInk", "surface"],
  ["negativeInk", "surfaceSubtle"],
  ["storyInk", "storyPaper"],
  ["storyInkMuted", "storyPaper"],
];

// Marks and outlines that aren't text: 3:1 against what they sit on.
const NON_TEXT_PAIRS: [ColorName, ColorName][] = [
  ["mark", "shell"],
  ["accent", "bg"],
  ["accent", "surface"],
  ["borderStrong", "surface"],
  ["borderStrong", "surfaceSubtle"],
  ["positive", "bg"],
  ["positive", "surface"],
  ["positive", "surfaceSubtle"],
  ["warning", "bg"],
  ["warning", "surface"],
  ["warning", "surfaceSubtle"],
  ["negative", "bg"],
  ["negative", "surface"],
  ["negative", "surfaceSubtle"],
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
    ["surface", "surfaceSubtle"],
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
const CATALOGUE: LookSeeds[] = LOOKS.flatMap(({ name, band, ground, accent, second, type }) =>
  SHELLS.map((shell) => ({ name: `${name}, ${shell}`, band, ground, accent, second, shell, type })),
);

const pageOf = (seeds: LookSeeds) => deriveTokens(seeds).bg;

function looksIn(band: Band): LookSeeds[] {
  return LOOKS.filter((entry) => entry.band === band);
}

function isCream(ground: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((start) =>
    Number.parseInt(ground.slice(start, start + 2), 16),
  );
  return blue >= CREAM.minBlue && blue <= green && green <= red && red - blue >= CREAM.minWarmth;
}

function creamGrounds(seeds: LookSeeds): string[] {
  const tokens = deriveTokens(seeds);
  return [tokens.bg, tokens.surfaceSubtle, tokens.surface].filter(isCream);
}

const toLinear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
const fromLinear = (channel: number) =>
  channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;

function asDeuteranope(hex: string): string {
  const linear = [1, 3, 5].map((start) =>
    toLinear(Number.parseInt(hex.slice(start, start + 2), 16) / 255),
  );
  const seen = DEUTERANOPIA.map((row) =>
    Math.min(1, Math.max(0, row[0] * linear[0] + row[1] * linear[1] + row[2] * linear[2])),
  );
  const pairs = seen.map((channel) =>
    Math.round(fromLinear(channel) * 255)
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${pairs.join("")}`;
}

interface Oklab {
  l: number;
  a: number;
  b: number;
}

function toOklab(hex: string): Oklab {
  const { l, c, h } = toOklch(hex);
  const radians = (h * Math.PI) / 180;
  return { l, a: c * Math.cos(radians), b: c * Math.sin(radians) };
}

function oklabDistance(first: string, second: string): number {
  const [x, y] = [toOklab(first), toOklab(second)];
  return Math.hypot(x.l - y.l, x.a - y.a, x.b - y.b);
}

interface TonePair {
  first: (typeof TONES)[number];
  second: (typeof TONES)[number];
}

const TONE_PAIRS: TonePair[] = TONES.flatMap((first, index) =>
  TONES.slice(index + 1).map((second) => ({ first, second })),
);

describe("the look in src/look.ts", () => {
  const tokens = deriveTokens(look);

  it.each(TEXT_PAIRS)("%s reads on %s", (foreground, background) => {
    expect(contrast(tokens[foreground], tokens[background])).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it("draws marks, outlines, charts, initials and story grounds that read", () => {
    expect(problems(tokens)).toEqual([]);
  });

  it("lays no cream or beige page, fill or card", () => {
    expect(creamGrounds(look)).toEqual([]);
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

  it("keeps every ground near-neutral, leaning warm or cool", () => {
    const tinted = LOOKS.flatMap((seeds) => {
      const tokens = deriveTokens(seeds);
      return [tokens.bg, tokens.surfaceSubtle, tokens.surface]
        .filter((ground) => toOklch(ground).c > MAX_GROUND_CHROMA)
        .map((ground) => `${seeds.name} ${ground}`);
    });
    expect([GROUND_CHROMA <= MAX_GROUND_CHROMA, tinted]).toEqual([true, []]);
  });

  it("lays no look on a cream or beige page, fill or card", () => {
    const cream = LOOKS.flatMap((seeds) =>
      creamGrounds(seeds).map((ground) => `${seeds.name} ${ground}`),
    );
    expect(cream).toEqual([]);
  });

  it("puts white cards on light grounds no darker than the demos'", () => {
    const off = LOOKS.filter((seeds) => seeds.band !== "dark").flatMap((seeds) => {
      const tokens = deriveTokens(seeds);
      const dark = [tokens.bg, tokens.surfaceSubtle].filter(
        (ground) => toOklch(ground).l < LIGHT_GROUND_MIN_L,
      );
      const card = tokens.surface === "#FFFFFF" ? [] : [`card ${tokens.surface}`];
      return [...dark, ...card].map((problem) => `${seeds.name} ${problem}`);
    });
    expect(off).toEqual([]);
  });

  it("keeps each light accent vivid, at its seed's saturation", () => {
    const dull = looksIn("light")
      .concat(looksIn("mid"))
      .filter((seeds) => toOklch(deriveTokens(seeds).accent).c < MIN_ACCENT_CHROMA)
      .map(({ name }) => name);
    expect(dull).toEqual([]);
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

  it("fills the warning with a clear amber", () => {
    const off = LOOKS.map((seeds) => ({
      name: seeds.name,
      ...toOklch(deriveTokens(seeds).warning),
    }))
      .filter(({ h, c }) => h < AMBER.minHue || h > AMBER.maxHue || c < AMBER.minChroma)
      .map(({ name }) => name);
    expect(off).toEqual([]);
  });

  it("sets the state fills a tenth of lightness apart", () => {
    const close = LOOKS.flatMap((seeds) => {
      const tokens = deriveTokens(seeds);
      return TONE_PAIRS.filter(
        ({ first, second }) =>
          Math.abs(toOklch(tokens[first]).l - toOklch(tokens[second]).l) < MIN_TONE_LIGHTNESS_GAP,
      ).map(({ first, second }) => `${seeds.name} ${first} and ${second}`);
    });
    expect(close).toEqual([]);
  });

  it("keeps the state fills apart for a deuteranope", () => {
    const close = LOOKS.flatMap((seeds) => {
      const tokens = deriveTokens(seeds);
      return TONE_PAIRS.filter(
        ({ first, second }) =>
          oklabDistance(asDeuteranope(tokens[first]), asDeuteranope(tokens[second])) <
          MIN_DEUTERANOPIA_GAP,
      ).map(({ first, second }) => `${seeds.name} ${first} and ${second}`);
    });
    expect(close).toEqual([]);
  });

  it("spreads the light accents round the wheel rather than bunching them in one hue", () => {
    const hues = looksIn("light").map((seeds) => toOklch(seeds.accent).h);
    const crowded = Array.from({ length: 360 / 5 }, (_, step) => step * 5)
      .map((start) => ({
        start,
        count: hues.filter((value) => (value - start + 360) % 360 < HUE_ARC).length,
      }))
      .filter(({ count }) => count / hues.length > MAX_ARC_SHARE);
    expect(crowded).toEqual([]);
  });
});
