import type { CSSProperties } from "react";

import { look } from "../look";
import { CATEGORY_SEEDS, METABASE_BRAND, METABASE_FONT, METABASE_FONT_FILES } from "./palette";
import type { FontFile, Look } from "./palette";

export const TEXT_CONTRAST = 4.5;
// A little over the floor, so a rounding step in a mix never lands a color under it.
const TEXT_TARGET = 4.6;
const NON_TEXT_TARGET = 3.1;
const MIX_STEP = 0.01;
const MODE = "light";
const WHITE = "#FFFFFF";
const NEAR_BLACK = "#1C1B1A";
const BLACK = "#000000";
// How much of the brand tints the selected row and a checked state, and a row under the pointer:
// for Metabase's brand they give #DCECF9, beside Metabase's own #DAEBF9, and its own #F3F8FD.
const SELECTED_TINT = 0.2;
// The least the selected tint stands off the surface, as Metabase's own does.
const SELECTED_CONTRAST = 1.2;
const HOVER_TINT = 0.07;

// Metabase's own appearance, as an instance that whitelabels nothing shows it. A dark app changes
// MODE and the grounds and text here, and the brand's tokens below derive against whichever they
// are: no amount or floor reads a light value of its own.
export const METABASE_TOKENS = {
  mode: MODE,

  radiusControl: "8px",

  bg: "#F9F9FA",
  surface: WHITE,
  surfaceSubtle: "#F2F2F3",
  surfaceHover: "#F8F8F9",
  border: "#DCDFE0",
  borderStrong: "#828A8F",
  shadowInk: NEAR_BLACK,

  text: "#2F3C45",
  textSecondary: "#656F76",

  positive: "#0C5823",
  positiveSubtle: "#D8E4DC",
  positiveInk: "#0C5823",
  warning: "#B47800",
  warningSubtle: "#F3E9D6",
  warningInk: "#8B5F07",
  negative: "#B82A24",
  negativeSubtle: "#F4DDDC",
  negativeInk: "#B82A24",
};

// The tokens a brand replaces, Metabase's own among them. Its brand is 2.9:1 on white, so the
// template gives its text the deeper #386C99, the template's own. The filled button and the mark
// take #1871BF, Metabase's own button blue where no brand is set; an instance's brand fills both as
// it is. The SDK's focus ring takes Metabase's input-focus blue, which reads 4.2:1 on the selected
// tint, under text's 4.5:1.
const METABASE_BRAND_TOKENS = {
  accent: METABASE_BRAND,
  accentSubtle: "#DCECF9",
  accentHover: "#F3F8FD",
  accentInk: "#386C99",
  focus: "#1871BF",
  accentLine: "#4896DB",
  onAccent: NEAR_BLACK,

  primary: "#1871BF",
  onPrimary: WHITE,
  mark: "#1871BF",
  onMark: WHITE,
};

type BrandTokens = typeof METABASE_BRAND_TOKENS;
type Grounds = typeof METABASE_TOKENS;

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

// The template's lightness-contrast floor for all text, Lc 45: APCA's minimum for large, heavy
// text, under its Lc 60 for content text. A label clears it and WCAG 2's ratio both, so on a fill
// where near-black passes the ratio but not Lc 45 it takes black. A mid-tone fill that no label
// clears both on takes the one with the higher ratio, under Lc 45.
export const APCA_TEXT_MIN = 45;

// SAPC-APCA 0.0.98G: the screen luminance, its soft clamp near black, then the exponents for each
// polarity, the scale, the offset and the clip below which it reports no contrast at all.
function apcaLuminance(hex: string): number {
  const [red, green, blue] = parseHex(hex).map((channel) => (channel / 255) ** 2.4);
  const y = 0.2126729 * red + 0.7151522 * green + 0.072175 * blue;
  return y < 0.022 ? y + (0.022 - y) ** Math.SQRT2 : y;
}

// APCA's lightness contrast of text on a background, as an unsigned Lc from 0 to about 106.
export function apcaContrast(text: string, background: string): number {
  const [textY, backgroundY] = [apcaLuminance(text), apcaLuminance(background)];
  const raw =
    backgroundY > textY
      ? (backgroundY ** 0.56 - textY ** 0.57) * 1.14
      : (textY ** 0.62 - backgroundY ** 0.65) * 1.14;
  return raw < 0.1 ? 0 : (raw - 0.027) * 100;
}

export function reads(color: string, ground: string): boolean {
  return contrast(color, ground) >= TEXT_TARGET && apcaContrast(color, ground) >= APCA_TEXT_MIN;
}

function toward(from: string, to: string, holds: (color: string) => boolean): string {
  for (let amount = 0; amount <= 1; amount += MIX_STEP) {
    const color = mix(from, to, amount);
    if (holds(color)) {
      return color;
    }
  }
  return to;
}

// The brand, mixed toward the app's own text until it `fits` every ground it sits on: it deepens on
// a light page and lightens on a dark one, whichever way the text lies.
function deepen(
  brand: string,
  text: string,
  grounds: string[],
  fits: (color: string, ground: string) => boolean,
): string {
  return toward(brand, text, (color) => grounds.every((ground) => fits(color, ground)));
}

// The color with its grey taken out: its deepest shade before black, in the same hue. Through it a
// yellow deepens to gold rather than olive.
function vivid(color: string): string {
  const channels = parseHex(color);
  const grey = Math.min(...channels);
  return toHex(channels.map((channel) => channel - grey));
}

// The first color that holds on the way from `start` through the stops, each a step further in
// lightness.
function along(start: string, stops: readonly string[], holds: (color: string) => boolean): string {
  let from = start;
  for (const stop of stops) {
    if (holds(stop)) {
      return toward(from, stop, holds);
    }
    from = stop;
  }
  return from;
}

// The color's tint or shade that stands `ratio` off white, deepening toward `end`.
function shade(color: string, ratio: number, end = BLACK): string {
  return along(WHITE, [color, vivid(color), end], (tone) => contrast(tone, WHITE) >= ratio);
}

// A breakout's colors from the one color a request names: the color itself, then its shades a step
// of contrast on white apart, nearest first, deeper before paler. Past BREAKOUT_SHADES values one
// hue's shades stop parting, so a longer breakout takes the chart series.
const BREAKOUT_SHADES = 4;
const BREAKOUT_STEP = 1.6;
// The palest and the deepest shade, as a ratio on white: past them shades stop parting.
const SHADE_RATIO = { min: 1.35, max: 16 } as const;
// A yellow deepened toward black turns olive, so its deeper shades head for a brown instead and read
// amber. A yellow has no blue in its vivid and its green within YELLOW_GREEN of its red.
const BROWN = "#401000";
const YELLOW_GREEN = { min: 0.68, max: 1.08 } as const;

function deepest(color: string): string {
  const [red, green, blue] = parseHex(vivid(color));
  const warmth = green / red;
  return blue === 0 && warmth >= YELLOW_GREEN.min && warmth <= YELLOW_GREEN.max ? BROWN : BLACK;
}

export function breakoutShades(color: string): string[] {
  const ratio = contrast(color, WHITE);
  const levels = Array.from({ length: BREAKOUT_SHADES - 1 }, (_, at) => BREAKOUT_STEP ** (at + 1))
    .flatMap((step) => [ratio * step, ratio / step])
    .filter((level) => level >= SHADE_RATIO.min && level <= SHADE_RATIO.max)
    .slice(0, BREAKOUT_SHADES - 1);
  return [color, ...levels.map((level) => shade(color, level, deepest(color)))];
}

// A thin line or dot in the brand, deepened until it shows on the panel. On a light page it deepens
// as a breakout's shades do, keeping its hue, so a yellow reads amber, not olive; on a dark page it
// lightens toward the text.
function lineColor(brand: string, grounds: Grounds): string {
  if (grounds.mode !== "light") {
    const shows = (color: string, ground: string) => contrast(color, ground) >= NON_TEXT_TARGET;
    return deepen(brand, grounds.text, [grounds.surface], shows);
  }
  return along(brand, [vivid(brand), deepest(brand)], (tone) => {
    return contrast(tone, grounds.surface) >= NON_TEXT_TARGET;
  });
}

// A pale brand mixes into the surface further, then toward the text, until the tint shows.
function selectedTint(brand: string, { surface, text }: Grounds): string {
  for (let amount = SELECTED_TINT; amount <= 1; amount += MIX_STEP) {
    const tint = mix(surface, brand, amount);
    if (contrast(tint, surface) >= SELECTED_CONTRAST) {
      return tint;
    }
  }
  for (let amount = 0; amount <= 1; amount += MIX_STEP) {
    const tint = mix(brand, text, amount);
    if (contrast(tint, surface) >= SELECTED_CONTRAST) {
      return tint;
    }
  }
  return text;
}

function brandTokens(brand: string, grounds: Grounds): BrandTokens {
  const accentSubtle = selectedTint(brand, grounds);
  // The brand fills a shape as it is, however pale, under the first label that reads on it; a
  // mid-tone brand that none reads on takes whichever of white and black has the higher ratio.
  const readable = [WHITE, NEAR_BLACK, BLACK].find((label) => reads(label, brand));
  const higherRatio = contrast(WHITE, brand) > contrast(BLACK, brand) ? WHITE : BLACK;
  const onBrand = readable ?? higherRatio;
  const accentInk = deepen(brand, grounds.text, [grounds.bg, grounds.surface, accentSubtle], reads);
  return {
    accent: brand,
    accentSubtle,
    accentHover: mix(grounds.surface, brand, HOVER_TINT),
    accentInk,
    focus: accentInk,
    accentLine: lineColor(brand, grounds),
    onAccent: onBrand,

    primary: brand,
    onPrimary: onBrand,
    mark: brand,
    onMark: onBrand,
  };
}

// Metabase's own brand tokens are set for its light grounds; a dark app derives them from its brand.
function metabaseBrandTokens(grounds: Grounds): BrandTokens {
  return grounds.mode === "light" ? METABASE_BRAND_TOKENS : brandTokens(METABASE_BRAND, grounds);
}

// A pale brand's series takes the shade its line does in every mark, its bars and a breakout's
// slot among them, so a category keeps one color from chart to chart. A requested color's shades
// stay as they are: their own steps apart hold only from the color itself.
function seriesOf(colors: readonly string[], brand: string, line: string): readonly string[] {
  const shaded = colors.join() === breakoutShades(brand).join();
  return shaded ? colors : colors.map((color) => (color === brand ? line : color));
}

export function deriveTokens(
  { brand, charts, breakout, font }: Look,
  grounds: Grounds = METABASE_TOKENS,
) {
  const brandSet = brand === null ? metabaseBrandTokens(grounds) : brandTokens(brand, grounds);
  return {
    ...grounds,
    ...brandSet,
    // Secondary text on a selected row's tint: Metabase's own reads 4.2:1 there, under the floor.
    textSecondarySelected: deepen(
      grounds.textSecondary,
      grounds.text,
      [brandSet.accentSubtle],
      reads,
    ),
    fontSans: font,
    fontDisplay: font,
    charts: brand === null ? charts : seriesOf(charts, brand, brandSet.accentLine),
    breakout: brand === null ? breakout : seriesOf(breakout, brand, brandSet.accentLine),
    hues: CATEGORY_SEEDS,
  };
}

export type Tokens = ReturnType<typeof deriveTokens>;

type TokenStyle = CSSProperties & Record<`--${string}`, string>;

const OWN_PREFIX = /^(?:font|radius)[A-Z]/;

function rootStyle(tokens: Tokens): TokenStyle {
  const style: TokenStyle = { colorScheme: tokens.mode };
  for (const [key, value] of Object.entries(tokens)) {
    if (typeof value === "string" && key !== "mode") {
      const name = key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      const prefix = OWN_PREFIX.test(key) ? "" : "app-";
      style[`--${prefix}${name}`] = value;
    }
  }
  return style;
}

// The instance's own files go under the family Metabase gives them, so the SDK's components, which
// name that family, draw in them too.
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
  ...fontFaceRules(look.fontFamily, look.fontFiles),
].join("\n");
