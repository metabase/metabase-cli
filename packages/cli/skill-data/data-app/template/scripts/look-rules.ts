// The look's own floor, which `npm run check:design` holds src/look.ts to: every token it derives
// reads on its ground, the panels part from the fill inside them, and the state fills part.
import type { LookSeeds } from "../src/kit/palette";
import {
  NON_TEXT_CONTRAST,
  TEXT_CONTRAST,
  contrast,
  deriveTokens,
  lightness,
  toOklch,
} from "../src/kit/tokens";
import type { Tokens } from "../src/kit/tokens";
import type { Finding } from "./design-rules";

export const LOOK_FILE = "src/look.ts";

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

// Marks and outlines that aren't text: 3:1 against what they sit on. Metabase's brand and its
// chart series sit under it on white, as Metabase draws them, so they carry no text.
const NON_TEXT_PAIRS: [ColorName, ColorName][] = [
  ["mark", "shell"],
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
export function tokenProblems(tokens: Tokens): string[] {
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

function warningOff(seeds: LookSeeds): string[] {
  const { h, c } = toOklch(deriveTokens(seeds).warning);
  return h < AMBER.minHue || h > AMBER.maxHue || c < AMBER.minChroma ? ["warning"] : [];
}

function tonesClose(seeds: LookSeeds): string[] {
  const tokens = deriveTokens(seeds);
  return TONE_PAIRS.filter(
    ({ first, second }) =>
      Math.abs(toOklch(tokens[first]).l - toOklch(tokens[second]).l) < MIN_TONE_LIGHTNESS_GAP ||
      oklabDistance(asDeuteranope(tokens[first]), asDeuteranope(tokens[second])) <
        MIN_DEUTERANOPIA_GAP,
  ).map(({ first, second }) => `${first} and ${second}`);
}

// Each way src/look.ts misses the floor, as findings on its `export const look` line.
export function checkLook(seeds: LookSeeds, text: string): Finding[] {
  const line = text.split("\n").findIndex((row) => row.startsWith("export const look")) + 1;
  const groups = [
    { label: "Its tokens don't read", problems: tokenProblems(deriveTokens(seeds)) },
    { label: "Its state fills are off", problems: [...warningOff(seeds), ...tonesClose(seeds)] },
  ];
  return groups
    .filter((group) => group.problems.length > 0)
    .map((group) => ({
      file: LOOK_FILE,
      line,
      rule: "look",
      message: `${group.label}: ${group.problems.join(", ")}.`,
    }));
}
