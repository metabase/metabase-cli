import { BLACK, BROWN, WHITE } from "./palette";

export const MIX_STEP = 0.01;

export function parseHex(hex: string): number[] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) {
    throw new Error(`Write ${hex} as #RRGGBB`);
  }
  return [match[1], match[2], match[3]].map((pair) => Number.parseInt(pair, 16));
}

export function toHex(rgb: number[]): string {
  const pairs = rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0"));
  return `#${pairs.join("")}`.toUpperCase();
}

export function mix(from: string, to: string, amount: number): string {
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

export function toward(from: string, to: string, holds: (color: string) => boolean): string {
  for (let amount = 0; amount <= 1; amount += MIX_STEP) {
    const color = mix(from, to, amount);
    if (holds(color)) {
      return color;
    }
  }
  return to;
}

// The color at full saturation: its grey taken out, in the same hue. Through it a yellow deepens to
// gold rather than olive.
export function vivid(color: string): string {
  const channels = parseHex(color);
  const grey = Math.min(...channels);
  return toHex(channels.map((channel) => channel - grey));
}

// One straight mix toward black greys a color on its way, so a path walks through stops instead,
// each a step further in lightness.
export function along(
  start: string,
  stops: readonly string[],
  holds: (color: string) => boolean,
): string {
  let from = start;
  for (const stop of stops) {
    if (holds(stop)) {
      return toward(from, stop, holds);
    }
    from = stop;
  }
  return from;
}

// The stops a color deepens through past itself: its vivid, so a deeper shade keeps its hue rather
// than greying, then `end`. A yellow heads for BROWN with no stop at its vivid, which for a pale
// yellow is already olive.
export function deepening(color: string, end: string): readonly string[] {
  return end === BROWN ? [BROWN] : [vivid(color), end];
}

export function shade(color: string, ratio: number, end = BLACK): string {
  return along(WHITE, [color, ...deepening(color, end)], (tone) => contrast(tone, WHITE) >= ratio);
}

// A breakout's colors from the one color a request names: the color itself, then its shades at its
// own contrast on white times and over BREAKOUT_STEP and its powers, nearest first, deeper before
// paler. Past BREAKOUT_SHADES values one hue's shades stop parting, so a longer breakout takes the
// chart series.
const BREAKOUT_SHADES = 4;
const BREAKOUT_STEP = 1.6;
// The palest and the deepest shade, as a ratio on white: past them shades stop parting.
export const SHADE_RATIO = { min: 1.35, max: 16 } as const;
// A yellow deepened toward black turns olive, so its deeper shades head for BROWN instead and read
// amber. A yellow has no blue in its vivid and its green within YELLOW_GREEN of its red.
const YELLOW_GREEN = { min: 0.68, max: 1.08 } as const;

export function deepest(color: string): string {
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
