import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  APCA_TEXT_MIN,
  NON_TEXT_CONTRAST,
  TEXT_CONTRAST,
  apcaContrast,
  contrast,
  deriveTokens,
  fontFaceRules,
  lightness,
  storyPalette,
  toOklch,
} from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import type {
  StoryPalette,
  StorySurface,
  Tokens,
} from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import { CHART_FAMILIES } from "../../packages/cli/skill-data/data-app/template/src/kit/palette";
import {
  lookFromInstance,
  readInstanceLook,
} from "../../packages/cli/skill-data/data-app/template/scripts/instance-look";

// CIE L* points between a card and the fill inside it: below this they read as one layer.
const MIN_LAYER_GAP = 3;
const CHART_COUNT = 8;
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
  ["onShell", "shell"],
  ["onShellMuted", "shell"],
  ["onMark", "mark"],
  ["onPrimary", "primary"],
  ["onPrimary", "primaryHover"],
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

// Marks and outlines that aren't text: 3:1 against what they sit on. The brand and its chart series
// may sit under it on white, as Metabase draws them, so they carry no text, and the mark carries
// its own ink.
const NON_TEXT_PAIRS: [ColorName, ColorName][] = [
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
function tokenProblems(tokens: Tokens): string[] {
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
  const layers =
    Math.abs(lightness(tokens.surface) - lightness(tokens.surfaceSubtle)) < MIN_LAYER_GAP
      ? ["surface and surfaceSubtle one tint"]
      : [];
  const series =
    tokens.charts[0] === tokens.accent && new Set(tokens.charts).size === CHART_COUNT
      ? []
      : ["chart series"];
  return [...weakText, ...weakMarks, ...weakGrounds, ...weakIdentity, ...layers, ...series];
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

function warningOff(tokens: Tokens): string[] {
  const { h, c } = toOklch(tokens.warning);
  return h < AMBER.minHue || h > AMBER.maxHue || c < AMBER.minChroma ? ["warning"] : [];
}

function tonesClose(tokens: Tokens): string[] {
  return TONE_PAIRS.filter(
    ({ first, second }) =>
      Math.abs(toOklch(tokens[first]).l - toOklch(tokens[second]).l) < MIN_TONE_LIGHTNESS_GAP ||
      oklabDistance(asDeuteranope(tokens[first]), asDeuteranope(tokens[second])) <
        MIN_DEUTERANOPIA_GAP,
  ).map(({ first, second }) => `${first} and ${second}`);
}

// Metabase's own selected background (`brand-hover`), row hover (`brand-hover-light`) and subtle
// surface (`bg-light`).
const METABASE_SELECTED = "#DAEBF9";
const METABASE_HOVER = "#F3F8FD";
const METABASE_SUBTLE = "#F2F2F3";
// CIE L* points a derived tint may sit from Metabase's own.
const MAX_TINT_DRIFT = 1;
// CIE L* points between a primary button and its hover.
const MIN_HOVER_GAP = 3;

const tokens = deriveTokens(look);

describe("tokens.ts, for Metabase's look", () => {
  it("keeps Metabase's colors and font as src/look.ts gives them", () => {
    expect({
      bg: tokens.bg,
      surface: tokens.surface,
      border: tokens.border,
      text: tokens.text,
      textSecondary: tokens.textSecondary,
      accent: tokens.accent,
      primary: tokens.primary,
      onPrimary: tokens.onPrimary,
      charts: tokens.charts,
      fontSans: tokens.fontSans,
    }).toEqual({
      bg: "#F9F9FA",
      surface: "#FFFFFF",
      border: "#DCDFE0",
      text: "#2F3C45",
      textSecondary: "#656F76",
      accent: "#509EE3",
      primary: "#3B75A7",
      onPrimary: "#FFFFFF",
      charts: [
        "#509EE3",
        "#88BF4D",
        "#A989C5",
        "#EF8C8C",
        "#F9D45C",
        "#F2A86F",
        "#98D9D9",
        "#7172AD",
      ],
      fontSans: 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif',
    });
  });

  it("keeps the state fills amber and apart, in a grey print and to a deuteranope", () => {
    expect([...warningOff(tokens), ...tonesClose(tokens)]).toEqual([]);
  });

  it("tints the selected row, a row's hover and a panel's fill within a step of Metabase's own", () => {
    const drift = (derived: string, metabase: string) =>
      Math.abs(lightness(derived) - lightness(metabase)) <= MAX_TINT_DRIFT;
    expect([
      drift(tokens.accentSubtle, METABASE_SELECTED),
      drift(tokens.accentHover, METABASE_HOVER),
      drift(tokens.surfaceSubtle, METABASE_SUBTLE),
    ]).toEqual([true, true, true]);
  });

  it("labels the primary button and its hover by both of check:render's floors", () => {
    const reads = (label: string, fill: string) =>
      contrast(label, fill) >= TEXT_CONTRAST && apcaContrast(label, fill) >= APCA_TEXT_MIN;
    expect([
      reads(tokens.onPrimary, tokens.primary),
      reads(tokens.onPrimary, tokens.primaryHover),
    ]).toEqual([true, true]);
  });

  it("moves the primary button's hover clear of it", () => {
    expect(
      Math.abs(lightness(tokens.primaryHover) - lightness(tokens.primary)),
    ).toBeGreaterThanOrEqual(MIN_HOVER_GAP);
  });
});

// Brands an instance may set: a deep green, a pale yellow, a mid blue, white and black.
const BRANDS = ["#1A6B54", "#FFCC00", "#509EE3", "#FFFFFF", "#000000"];

function brandTokens(brand: string): Tokens {
  const read = JSON.stringify({ "application-colors": { brand } });
  return deriveTokens(lookFromInstance(readInstanceLook(read)));
}

describe("tokens.ts, for any look an instance gives", () => {
  it("reads: every text color on its ground, every mark on its own", () => {
    expect([tokens, ...BRANDS.map(brandTokens)].map(tokenProblems)).toEqual([
      [],
      [],
      [],
      [],
      [],
      [],
    ]);
  });

  it("keeps a pale brand as it is where it fills a shape under its ink, and deepens its text", () => {
    const yellow = brandTokens("#FFCC00");
    expect({
      accent: yellow.accent,
      primary: yellow.primary,
      onPrimary: yellow.onPrimary,
      mark: yellow.mark,
      charts0: yellow.charts[0],
      accentInk: yellow.accentInk,
    }).toEqual({
      accent: "#FFCC00",
      primary: "#FFCC00",
      onPrimary: "#2F3C45",
      mark: "#FFCC00",
      charts0: "#FFCC00",
      accentInk: "#80690F",
    });
  });
});

describe("fontFaceRules", () => {
  it("declares each file under the family it's given, and nothing without files", () => {
    const files = [
      { src: "https://fonts.example.com/brand-400.woff2", fontWeight: 400, fontFormat: "woff2" },
    ];
    expect([fontFaceRules("Custom", files), fontFaceRules("Custom", [])]).toEqual([
      [
        '@font-face { font-family: "Custom"; src: url("https://fonts.example.com/brand-400.woff2") format("woff2"); font-weight: 400; font-style: normal; font-display: swap; }',
      ],
      [],
    ]);
  });
});

// An instance whose chart colors run from very pale to very deep, so every family's helper meets
// both ends.
const ODD_CHARTS = {
  "application-colors": {
    accent0: "#FFF3B0",
    accent1: "#0B2E13",
    accent2: "#FF00FF",
    accent3: "#00FFFF",
    accent4: "#7F7F7F",
    accent5: "#FF6A00",
    accent6: "#00635D",
    accent7: "#1A1A2E",
  },
};
const ODD_LOOK = lookFromInstance(readInstanceLook(JSON.stringify(ODD_CHARTS)));
// OKLCH hue degrees a chromatic shade may drift from its family's color.
const MAX_HUE_DRIFT = 6;
// OKLCH chroma below which a color has no hue to keep.
const MIN_HUED_CHROMA = 0.03;
// OKLCH lightness between neighbouring chart shades, so series side by side part.
const MIN_SHADE_GAP = 0.1;

function surfacesOf(palette: StoryPalette): [string, StorySurface][] {
  return [
    ["paper", palette.paper],
    ...palette.ramp.map((surface, step): [string, StorySurface] => [`ramp ${step}`, surface]),
    ["deep", palette.deep],
  ];
}

// Every way a palette's colors fail to read on its grounds, empty when they all do.
function storyProblems(palette: StoryPalette): string[] {
  return surfacesOf(palette).flatMap(([name, surface]) => {
    const texts = (["ink", "inkMuted", "accent"] as const).filter(
      (key) =>
        contrast(surface[key], surface.ground) < TEXT_CONTRAST ||
        apcaContrast(surface[key], surface.ground) < APCA_TEXT_MIN,
    );
    const marks = contrast(surface.mark, surface.ground) < NON_TEXT_CONTRAST ? ["mark"] : [];
    return [...texts, ...marks].map((key) => `${palette.family} ${key} on ${name}`);
  });
}

function hueDrift(color: string, seed: string): number {
  const { c, h } = toOklch(color);
  const drift = Math.abs(h - toOklch(seed).h) % 360;
  return c < MIN_HUED_CHROMA ? 0 : Math.min(drift, 360 - drift);
}

describe("storyPalette", () => {
  const looks = [look, ODD_LOOK];
  const palettes = looks.flatMap((seeds) =>
    CHART_FAMILIES.map((family) => storyPalette(family, seeds)),
  );

  it("takes the family's color from the instance's chart colors, Metabase's where it sets none", () => {
    expect([storyPalette("orange").seed, storyPalette("orange", ODD_LOOK).seed]).toEqual([
      "#F2A86F",
      "#FF6A00",
    ]);
  });

  it("reads: text, muted text and accent text by both floors, and the mark, on every ground of every family", () => {
    expect(palettes.flatMap(storyProblems)).toEqual([]);
  });

  it("steps every ground deeper than the last, a layer apart, and the deep ground darkest", () => {
    const shallow = palettes.filter((palette) => {
      const grounds = [palette.paper, ...palette.ramp.slice(1), palette.deep].map((surface) =>
        lightness(surface.ground),
      );
      return grounds.some((value, at) => at > 0 && grounds[at - 1] - value < MIN_LAYER_GAP);
    });
    expect(shallow.map((palette) => palette.family)).toEqual([]);
  });

  it("keeps every chromatic shade in its family's hue", () => {
    const drifting = palettes.flatMap((palette) =>
      [...palette.series, ...palette.ordered, palette.deep.ground, palette.paper.mark]
        .filter((color) => hueDrift(color, palette.seed) > MAX_HUE_DRIFT)
        .map((color) => `${palette.family} ${color}`),
    );
    expect(drifting).toEqual([]);
  });

  it("parts neighbouring series in lightness, and orders the levels palest first", () => {
    const close = palettes.filter((palette) => {
      const series = palette.series.map((color) => toOklch(color).l);
      const ordered = palette.ordered.map((color) => toOklch(color).l);
      return (
        series.some((value, at) => at > 0 && Math.abs(series[at - 1] - value) < MIN_SHADE_GAP) ||
        ordered.some((value, at) => at > 0 && ordered[at - 1] <= value)
      );
    });
    expect(close.map((palette) => palette.family)).toEqual([]);
  });
});
