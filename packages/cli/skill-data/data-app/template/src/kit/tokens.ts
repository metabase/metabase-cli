// Every color and font of the app, derived once from the look `npm run brief` wrote in
// src/look.ts. `src/kit/theme.ts` builds the SDK theme from `tokens`; the root element spreads
// `rootTokenStyle` and declares `fontFaces`, and CSS modules read `var(--app-*)`, `var(--font-*)`
// and `var(--story-*)`. Never change this file or src/look.ts.
import type { CSSProperties } from "react";

import { look } from "../look";
import {
  BLACK,
  CATEGORY_SEEDS,
  CUSTOM_FONT_FAMILY,
  IDENTITY_SEEDS,
  METABASE_FONT,
  METABASE_FONT_FILES,
  NEAR_BLACK,
  TONE_SEEDS,
  WHITE,
} from "./palette";
import type { ChartFamily, FontFile, LookSeeds } from "./palette";

export const TEXT_CONTRAST = 4.5;
export const NON_TEXT_CONTRAST = 3;
// A little over each floor, so a rounding step in a mix never lands a color under it.
const TEXT_TARGET = 4.6;
const NON_TEXT_TARGET = 3.1;
const MIX_STEP = 0.01;
const MODE = "light";
// How much of the text deepens the page into the fill inside a panel (a table's header, a
// skeleton), and of the brand tints the selected row and a checked state, and a row under the
// pointer: near Metabase's own #F2F2F3, #DAEBF9 and #F3F8FD.
const SUBTLE_FILL = 0.04;
const SELECTED_TINT = 0.2;
const HOVER_TINT = 0.07;
// How far a primary button's hover moves from it.
const PRIMARY_HOVER = 0.15;
// A state's chip under its words.
const CHIP_TINT = 0.16;
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

interface Oklch {
  l: number;
  c: number;
  h: number;
}

function parseHex(hex: string): number[] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) {
    throw new Error(`Write ${hex} as #RRGGBB`);
  }
  return [match[1], match[2], match[3]].map((pair) => Number.parseInt(pair, 16));
}

function toHex(rgb: number[]): string {
  const pairs = rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0"));
  return `#${pairs.join("")}`.toUpperCase();
}

// `amount` 0 is `from`, 1 is `to`, mixed channel by channel.
function mix(from: string, to: string, amount: number): string {
  const to255 = parseHex(to);
  return toHex(parseHex(from).map((channel, index) => channel + (to255[index] - channel) * amount));
}

function luminance(hex: string): number {
  const linear = parseHex(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrast(foreground: string, background: string): number {
  const [first, second] = [luminance(foreground), luminance(background)];
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

// APCA's floor for any text, Lc 45. WCAG 2's ratio passes dark text on a mid-tone fill (black on a
// mid purple at 4.6:1) that reads as mud; APCA's lightness contrast, Lc 33 there, does not.
export const APCA_TEXT_MIN = 45;
// SAPC-APCA 0.0.98G's constants: the screen luminance, the soft clamp near black, the exponents
// for each polarity, the scale and the offset.
const APCA = {
  gamma: 2.4,
  coefficients: [0.2126729, 0.7151522, 0.072175],
  blackThreshold: 0.022,
  blackClamp: Math.SQRT2,
  deltaMin: 0.0005,
  normalBackground: 0.56,
  normalText: 0.57,
  reverseBackground: 0.65,
  reverseText: 0.62,
  scale: 1.14,
  offset: 0.027,
  clip: 0.1,
} as const;

function apcaLuminance(hex: string): number {
  const [red, green, blue] = parseHex(hex).map((channel) => (channel / 255) ** APCA.gamma);
  const [kRed, kGreen, kBlue] = APCA.coefficients;
  const y = kRed * red + kGreen * green + kBlue * blue;
  return y < APCA.blackThreshold ? y + (APCA.blackThreshold - y) ** APCA.blackClamp : y;
}

// APCA's lightness contrast of text on a background, as an unsigned Lc from 0 to about 106.
export function apcaContrast(text: string, background: string): number {
  const textY = apcaLuminance(text);
  const backgroundY = apcaLuminance(background);
  if (Math.abs(backgroundY - textY) < APCA.deltaMin) {
    return 0;
  }
  const raw =
    backgroundY > textY
      ? (backgroundY ** APCA.normalBackground - textY ** APCA.normalText) * APCA.scale
      : (textY ** APCA.reverseText - backgroundY ** APCA.reverseBackground) * APCA.scale;
  return raw < APCA.clip ? 0 : (raw - APCA.offset) * 100;
}

// CIE L*, 0 to 100: how far apart two grounds read.
export function lightness(hex: string): number {
  const y = luminance(hex);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
}

const toLinear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

// Björn Ottosson's OKLab, in polar form: lightness 0 to 1, chroma, and hue in degrees.
export function toOklch(hex: string): Oklch {
  const [red, green, blue] = parseHex(hex).map((channel) => toLinear(channel / 255));
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, b),
    h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
  };
}

const fromLinear = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

function oklchToRgb({ l, c, h }: Oklch): number[] {
  const radians = (h * Math.PI) / 180;
  const [a, b] = [c * Math.cos(radians), c * Math.sin(radians)];
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ].map(fromLinear);
}

const GAMUT_EPSILON = 0.0005;
const CHROMA_STEP = 0.002;

// The color at that OKLCH lightness and hue, its chroma lowered until the screen can show it.
function fromOklch(color: Oklch): string {
  for (let c = color.c; c > 0; c -= CHROMA_STEP) {
    const rgb = oklchToRgb({ ...color, c });
    if (rgb.every((channel) => channel >= -GAMUT_EPSILON && channel <= 1 + GAMUT_EPSILON)) {
      return toHex(rgb.map((channel) => Math.min(Math.max(channel, 0), 1) * 255));
    }
  }
  return toHex(
    oklchToRgb({ ...color, c: 0 }).map((channel) => Math.min(Math.max(channel, 0), 1) * 255),
  );
}

// The first mix from `from` toward `to` that reaches `ratio` on every ground: the color closest to
// its seed that still reads.
function reach(from: string, to: string, grounds: string[], ratio: number): string {
  for (let amount = 0; amount <= 1; amount += MIX_STEP) {
    const candidate = mix(from, to, amount);
    if (grounds.every((ground) => contrast(candidate, ground) >= ratio)) {
      return candidate;
    }
  }
  return to;
}

// Whether text in `color` reads on `ground` by both floors `check:render` holds it to: WCAG 2's
// ratio and APCA's lightness contrast.
function reads(color: string, ground: string): boolean {
  return contrast(color, ground) >= TEXT_TARGET && apcaContrast(color, ground) >= APCA_TEXT_MIN;
}

// The first candidate that reads on `ground` by both floors, so the look's own ink wins over pure
// white. When none does, WCAG 2's ratio holds: the one with the most lightness contrast among
// those that clear it, else the one with the highest ratio.
function readableOn(ground: string, candidates: string[]): string {
  const first = candidates.find((candidate) => reads(candidate, ground));
  if (first) {
    return first;
  }
  const clearing = candidates.filter((candidate) => contrast(candidate, ground) >= TEXT_TARGET);
  if (clearing.length > 0) {
    return clearing.reduce((best, candidate) =>
      apcaContrast(candidate, ground) > apcaContrast(best, ground) ? candidate : best,
    );
  }
  return candidates.reduce((best, candidate) =>
    contrast(candidate, ground) > contrast(best, ground) ? candidate : best,
  );
}

interface StoryGround {
  name: string;
  ground: string;
  ink: string;
  inkMuted: string;
}

function storyGround(name: string, ground: string, inks: string[]): StoryGround {
  const ink = readableOn(ground, inks);
  return { name, ground, ink, inkMuted: reach(ground, ink, [ground], TEXT_TARGET) };
}

// A story's colors, all from one chart family: the paper, grounds that step deeper from it, a deep
// ground for an opening, and on each the text, the accent text and the marks that read there.
const PAPER = { l: 0.975, chroma: 0.12, maxChroma: 0.014 } as const;
const RAMP = { steps: 5, deepestL: 0.85, chroma: 0.4, maxChroma: 0.05 } as const;
const DEEP = { l: 0.3, chroma: 0.75, maxChroma: 0.1 } as const;
// The chart shades: lightness steps from the family's mark, deeper and paler in turn, for series
// that sit side by side; and from pale to deep, for ordered levels.
const SERIES_STEPS = [0, -0.14, 0.12, -0.24, 0.2] as const;
const ORDERED = { palest: 0.88, deepest: 0.32 } as const;
const SHADE_L = { min: 0.25, max: 0.9 } as const;

// What sits on one of a story's grounds: its text and muted text, an accent that reads as text
// there, and the family's color deepened (or lightened) just enough to show as a mark.
export interface StorySurface {
  ground: string;
  ink: string;
  inkMuted: string;
  accent: string;
  mark: string;
}

export interface StoryPalette {
  family: ChartFamily;
  // The family's color as the instance sets it.
  seed: string;
  paper: StorySurface;
  // Grounds from the paper, each a step deeper, for chapters or cards in turn.
  ramp: StorySurface[];
  // The family's dark shade, pushed darker, under light text: an opening, a title card.
  deep: StorySurface;
  // Series side by side in one chart: the mark first, then deeper and paler shades in turn.
  series: string[];
  // Ordered levels, palest first: ratings, sizes, steps.
  ordered: string[];
}

const LIGHTNESS_STEP = 0.005;

// The family's color moved in OKLCH lightness only, away from `ground`, until `holds` on it: its hue
// and as much of its chroma as the screen shows stay, where mixing toward black would grey it.
function reachLightness(seed: Oklch, ground: string, holds: (color: string) => boolean): string {
  const direction = contrast(WHITE, ground) > contrast(NEAR_BLACK, ground) ? 1 : -1;
  for (let l = seed.l; l >= 0 && l <= 1; l += direction * LIGHTNESS_STEP) {
    const candidate = fromOklch({ ...seed, l });
    if (holds(candidate)) {
      return candidate;
    }
  }
  return direction > 0 ? WHITE : NEAR_BLACK;
}

function storySurface(ground: string, seed: Oklch, inks: string[]): StorySurface {
  const ink = readableOn(ground, inks);
  const muted = toOklch(ground);
  return {
    ground,
    ink,
    inkMuted: reachLightness(muted, ground, (color) => reads(color, ground)),
    accent: reachLightness(seed, ground, (color) => reads(color, ground)),
    mark: reachLightness(seed, ground, (color) => contrast(color, ground) >= NON_TEXT_TARGET),
  };
}

function shade(hue: Oklch, l: number): string {
  return fromOklch({ ...hue, l: Math.min(Math.max(l, SHADE_L.min), SHADE_L.max) });
}

export function storyPalette(family: ChartFamily, seeds: LookSeeds = look): StoryPalette {
  const seed = seeds.families[family];
  const hue = toOklch(seed);
  const tinted = (l: number, share: number, most: number) =>
    fromOklch({ l, c: Math.min(hue.c * share, most), h: hue.h });
  const paper = tinted(PAPER.l, PAPER.chroma, PAPER.maxChroma);
  const ramp = Array.from({ length: RAMP.steps }, (_, step) => {
    const at = step / (RAMP.steps - 1);
    const l = PAPER.l + (RAMP.deepestL - PAPER.l) * at;
    const share = PAPER.chroma + (RAMP.chroma - PAPER.chroma) * at;
    const most = PAPER.maxChroma + (RAMP.maxChroma - PAPER.maxChroma) * at;
    return tinted(l, share, most);
  });
  const deep = tinted(Math.min(hue.l, DEEP.l), DEEP.chroma, DEEP.maxChroma);
  const inks = [seeds.text, NEAR_BLACK, WHITE, BLACK];
  const surface = (ground: string) => storySurface(ground, hue, inks);
  const deepest = ramp[ramp.length - 1] ?? paper;
  const mark = toOklch(storySurface(deepest, hue, inks).mark);
  // The first shade is the mark, moved only as far as every step from it stays on screen: a very
  // deep family color has no deeper shades to give.
  const lowest = SHADE_L.min - Math.min(...SERIES_STEPS);
  const highest = SHADE_L.max - Math.max(...SERIES_STEPS);
  const base = { ...mark, l: Math.min(Math.max(mark.l, lowest), highest) };
  const count = SERIES_STEPS.length;
  return {
    family,
    seed,
    paper: surface(paper),
    ramp: ramp.map(surface),
    deep: surface(deep),
    series: SERIES_STEPS.map((step) => shade(base, base.l + step)),
    ordered: Array.from({ length: count }, (_, at) =>
      shade(base, ORDERED.palest + ((ORDERED.deepest - ORDERED.palest) * at) / (count - 1)),
    ),
  };
}

// A story ground's colors as the variables the parts and `Scale` read, plus its background and
// text: spread it on the element the ground fills, `style={storyStyle(palette.deep)}`. The app's
// text and accent ink take the ground's, so the parts inside read on it.
export function storyStyle(surface: StorySurface): TokenStyle {
  return {
    background: surface.ground,
    color: surface.ink,
    "--story-ground": surface.ground,
    "--story-ink": surface.ink,
    "--story-ink-muted": surface.inkMuted,
    "--story-accent": surface.accent,
    "--story-mark": surface.mark,
    "--app-text": surface.ink,
    "--app-text-secondary": surface.inkMuted,
    "--app-accent-ink": surface.accent,
  };
}

export function deriveTokens(seeds: LookSeeds) {
  const ink = seeds.text;
  const ground = seeds.page;
  const surface = WHITE;
  const surfaceSubtle = mix(ground, ink, SUBTLE_FILL);
  const surfaceHover = mix(surfaceSubtle, surface, 0.5);
  const border = seeds.border;
  const borderStrong = reach(border, ink, [surface, surfaceSubtle], NON_TEXT_TARGET);
  const grounds = [ground, surface, surfaceSubtle];
  const textSecondary = seeds.textSecondary;

  // The brand fills marks, the selection and the first chart series as it is, however pale, under
  // whichever ink reads on it; its text and thin lines take the brand ink, deepened until it reads.
  const accent = seeds.accent;
  const accentSubtle = mix(surface, accent, SELECTED_TINT);
  const accentHover = mix(surface, accent, HOVER_TINT);
  const accentInk = reach(seeds.accentInk, NEAR_BLACK, [...grounds, accentSubtle], TEXT_TARGET);
  const labels = [WHITE, ink, NEAR_BLACK, BLACK];
  const onAccent = readableOn(accent, labels);
  const primary = seeds.primary;
  const onPrimary = readableOn(primary, labels);
  // A primary button's hover lifts toward its card while its label still reads, and otherwise
  // deepens.
  const lifted = mix(primary, surface, PRIMARY_HOVER);
  const primaryHover =
    contrast(onPrimary, lifted) >= TEXT_TARGET ? lifted : mix(primary, NEAR_BLACK, PRIMARY_HOVER);

  // A state splits as the accent does: its fill draws dots, bars and chips' edges, moved only as
  // far as a mark needs to show on the grounds, and its text takes the ink, on a pale chip of the
  // fill's hue.
  function tone(seed: string) {
    const fill = reach(seed, NEAR_BLACK, grounds, NON_TEXT_TARGET);
    const subtle = mix(surface, fill, CHIP_TINT);
    return { fill, ink: reach(fill, NEAR_BLACK, [...grounds, subtle], TEXT_TARGET), subtle };
  }
  const positive = tone(TONE_SEEDS.positive);
  const warning = tone(TONE_SEEDS.warning);
  const negative = tone(TONE_SEEDS.negative);

  const onIdentity = WHITE;
  const identity = IDENTITY_SEEDS.map((hueSeed) =>
    reach(hueSeed, BLACK, [onIdentity], TEXT_TARGET),
  );

  const charts = [...seeds.charts];
  const hues = Object.fromEntries(
    Object.entries(CATEGORY_SEEDS).map(([name, seed]) => [
      name,
      reach(seed, NEAR_BLACK, [surface], NON_TEXT_TARGET),
    ]),
  );

  // A story fills its cards and title slides whole: the primary, a pale and a deep chart color,
  // another pale one, and the text's own ground.
  const inks = [ink, surface, WHITE, NEAR_BLACK, BLACK];
  const storyGrounds: StoryGround[] = [
    storyGround("accent", primary, inks),
    storyGround("pale", mix(charts[1], WHITE, 0.55), inks),
    storyGround("deep", mix(charts[2], NEAR_BLACK, 0.45), inks),
    storyGround("soft", mix(charts[3], WHITE, 0.6), inks),
    storyGround("ink", mix(NEAR_BLACK, ink, 0.5), inks),
  ];

  return {
    look: seeds.name,
    mode: MODE,

    fontSans: seeds.font,
    fontDisplay: seeds.font,
    fontStory: seeds.font,
    fontMono: MONO,
    displayWeight: "700",
    displayTracking: "0",
    radiusControl: "8px",
    radiusPanel: "16px",

    bg: ground,
    surface,
    surfaceSubtle,
    surfaceHover,
    border,
    borderStrong,
    shadowInk: NEAR_BLACK,

    // The top bar is the panels' white, its mark the primary's fill.
    shell: surface,
    onShell: ink,
    onShellMuted: textSecondary,
    mark: primary,
    onMark: onPrimary,

    text: ink,
    textSecondary,

    // The one filled button per region; the brand marks the selection and state, nothing else.
    primary,
    primaryHover,
    onPrimary,
    accent,
    accentSubtle,
    accentHover,
    accentInk,
    onAccent,

    positive: positive.fill,
    positiveSubtle: positive.subtle,
    positiveInk: positive.ink,
    warning: warning.fill,
    warningSubtle: warning.subtle,
    warningInk: warning.ink,
    negative: negative.fill,
    negativeSubtle: negative.subtle,
    negativeInk: negative.ink,

    identity,
    onIdentity,
    charts,
    hues,

    storyPaper: ground,
    storyInk: ink,
    storyInkMuted: textSecondary,
    storyGrounds,
  };
}

export type Tokens = ReturnType<typeof deriveTokens>;

type TokenStyle = CSSProperties & Record<`--${string}`, string>;

// Each string token as a CSS variable, its key in kebab case: `--font-*`, `--display-*`,
// `--radius-*` and `--story-*` under their own names, the rest as `--app-*` (`onPrimary` is
// `--app-on-primary`). The mode sets the color scheme, and the look's name stays out.
const OWN_PREFIX = /^(?:font|display|radius|story)[A-Z]/;

function rootStyle(tokens: Tokens): TokenStyle {
  const style: TokenStyle = { colorScheme: tokens.mode };
  for (const [key, value] of Object.entries(tokens)) {
    if (typeof value === "string" && key !== "look" && key !== "mode") {
      const name = key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      style[`--${OWN_PREFIX.test(key) ? "" : "app-"}${name}`] = value;
    }
  }
  return style;
}

// The `@font-face` rules for one family's files. The instance's own files go under the family
// Metabase gives them, so the SDK's components, which name that family, draw in them too.
export function fontFaceRules(family: string, files: readonly FontFile[]): string[] {
  const name = JSON.stringify(family);
  return files.map(
    ({ src, fontWeight, fontFormat }) =>
      `@font-face { font-family: ${name}; src: url(${JSON.stringify(src)}) format(${JSON.stringify(fontFormat)}); font-weight: ${fontWeight}; font-style: normal; font-display: swap; }`,
  );
}

export const tokens = deriveTokens(look);
export const rootTokenStyle = rootStyle(tokens);
export const fontFaces = [
  ...fontFaceRules(METABASE_FONT, METABASE_FONT_FILES),
  ...fontFaceRules(CUSTOM_FONT_FAMILY, look.fontFiles),
].join("\n");
