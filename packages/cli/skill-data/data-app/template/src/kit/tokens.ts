// Every color and font of the app, derived once from the look in src/look.ts. `src/kit/theme.ts`
// builds the SDK theme from `tokens`; the root element spreads `rootTokenStyle` and declares
// `fontFaces`, and CSS modules read `var(--app-*)` and `var(--font-*)`. Never change this file or
// src/look.ts.
import type { CSSProperties } from "react";

import { look } from "../look";
import {
  BLACK,
  CATEGORY_SEEDS,
  CUSTOM_FONT_FAMILY,
  METABASE_FONT,
  METABASE_FONT_FILES,
  NEAR_BLACK,
  TONE_SEEDS,
  WHITE,
} from "./palette";
import type { FontFile, LookSeeds } from "./palette";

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
// The least the selected row's tint stands off the panel, as Metabase's own selected row does
// (#DAEBF9) and a teal or a violet brand's does at SELECTED_TINT: a pale brand mixes in further
// until it shows.
const SELECTED_CONTRAST = 1.2;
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

// Whether text in `color` reads on `ground` by both floors: WCAG 2's ratio and APCA's lightness
// contrast.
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

const LIGHTNESS_STEP = 0.005;
// Yellow darkened at its own hue turns olive. Between these OKLCH hues a color turns toward amber
// as it deepens, reaching AMBER_HUE at AMBER_AT_L, so its deep shades are amber and brown-orange,
// apart from each other in hue as well as lightness.
const YELLOW_HUES = { from: 75, to: 115 } as const;
const AMBER_HUE = 60;
const AMBER_AT_L = 0.3;
// The lightness a shade stays within: deeper reads as black, paler vanishes on white.
const SHADE_L = { min: 0.25, max: 0.9 } as const;

// The seed's hue at lightness `l`: its own, but a yellow's turns toward amber below the seed.
function hueAt(seed: Oklch, l: number): number {
  if (seed.h < YELLOW_HUES.from || seed.h >= YELLOW_HUES.to || l >= seed.l) {
    return seed.h;
  }
  const deepened = Math.min((seed.l - l) / (seed.l - AMBER_AT_L), 1);
  return seed.h + (AMBER_HUE - seed.h) * deepened;
}

// The seed moved in OKLCH lightness only, away from `ground`, until `holds` on it: its hue and as
// much of its chroma as the screen shows stay, where mixing toward black would grey it.
function reachLightness(seed: Oklch, ground: string, holds: (color: string) => boolean): string {
  const direction = contrast(WHITE, ground) > contrast(NEAR_BLACK, ground) ? 1 : -1;
  for (let l = seed.l; l >= 0 && l <= 1; l += direction * LIGHTNESS_STEP) {
    const candidate = fromOklch({ ...seed, l, h: hueAt(seed, l) });
    if (holds(candidate)) {
      return candidate;
    }
  }
  return direction > 0 ? WHITE : NEAR_BLACK;
}

// A shade of the mark at lightness `l`, turned as the seed turns there.
function shade(seed: Oklch, mark: Oklch, l: number): string {
  const at = Math.min(Math.max(l, SHADE_L.min), SHADE_L.max);
  return fromOklch({ ...mark, l: at, h: mark.h - hueAt(seed, mark.l) + hueAt(seed, at) });
}

// A breakout's colors from the one color a request names: the color itself, then its shades a step
// of OKLCH lightness apart, nearest first, deeper before paler. Past BREAKOUT_SHADES values one
// hue's shades stop parting, so a longer breakout takes the mixed chart series.
const BREAKOUT_SHADES = 4;
const BREAKOUT_STEP = 0.12;

export function breakoutShades(color: string): string[] {
  const seed = toOklch(color);
  const offsets = Array.from({ length: BREAKOUT_SHADES - 1 }, (_, at) => [
    -(at + 1),
    at + 1,
  ]).flat();
  const levels = offsets
    .map((offset) => seed.l + offset * BREAKOUT_STEP)
    .filter((l) => l >= SHADE_L.min && l <= SHADE_L.max)
    .slice(0, BREAKOUT_SHADES - 1);
  return [color, ...levels.map((l) => shade(seed, seed, l))];
}

// The selected row's tint: SELECTED_TINT of the brand on the panel, or more, until it stands off it.
function tintFrom(surface: string, accent: string): string {
  for (let amount = SELECTED_TINT; amount < 1; amount += MIX_STEP) {
    const candidate = mix(surface, accent, amount);
    if (contrast(candidate, surface) >= SELECTED_CONTRAST) {
      return candidate;
    }
  }
  return accent;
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
  const accentSubtle = tintFrom(surface, accent);
  const accentHover = mix(surface, accent, HOVER_TINT);
  const accentInk = reach(seeds.accentInk, NEAR_BLACK, [...grounds, accentSubtle], TEXT_TARGET);
  // A line, a point or a dot is too thin to show in a brand under 3:1 on the panel, so it takes the
  // brand deepened, in its own hue, just until it shows; a bar, a button and every other fill keep
  // the brand as it is.
  const accentLine =
    contrast(accent, surface) >= NON_TEXT_CONTRAST
      ? accent
      : reachLightness(
          toOklch(accent),
          surface,
          (color) => contrast(color, surface) >= NON_TEXT_TARGET,
        );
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

  const charts = [...seeds.charts];
  const breakout = [...seeds.breakout];
  const hues = Object.fromEntries(
    Object.entries(CATEGORY_SEEDS).map(([name, seed]) => [
      name,
      reach(seed, NEAR_BLACK, [surface], NON_TEXT_TARGET),
    ]),
  );

  return {
    look: seeds.name,
    mode: MODE,

    fontSans: seeds.font,
    fontDisplay: seeds.font,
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
    accentLine,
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

    charts,
    breakout,
    hues,
  };
}

export type Tokens = ReturnType<typeof deriveTokens>;

type TokenStyle = CSSProperties & Record<`--${string}`, string>;

// Each string token as a CSS variable, its key in kebab case: `--font-*`, `--display-*`,
// and `--radius-*` under their own names, the rest as `--app-*` (`onPrimary` is
// `--app-on-primary`). The mode sets the color scheme, and the look's name stays out.
const OWN_PREFIX = /^(?:font|display|radius)[A-Z]/;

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
