// Every color and font of the app, derived once from the seeds in src/look.ts. `src/theme.ts`
// builds the SDK theme from `tokens`; the root element spreads `rootTokenStyle`, and CSS modules
// read `var(--app-*)`, `var(--font-*)` and `var(--story-*)`. Change the look in src/look.ts, never
// here, then run `npm run check:design`: it checks every text color against its ground and that no
// ground is cream.
import type { CSSProperties } from "react";

import { look } from "./look";
import {
  BLACK,
  CATEGORY_SEEDS,
  IDENTITY_SEEDS,
  NEAR_BLACK,
  NEAR_WHITE,
  TONE_SEEDS,
  WHITE,
  modeOf,
} from "./palette";
import type { Band, GroundTone, LookSeeds, Mode, Shell, TypeName } from "./palette";

export const TEXT_CONTRAST = 4.5;
export const NON_TEXT_CONTRAST = 3;
// A little over each floor, so a rounding step in a mix never lands a color under it.
const TEXT_TARGET = 4.6;
const NON_TEXT_TARGET = 3.1;
// How far a filled control's OKLCH lightness moves, a step at a time, for its label to read.
const LABEL_FILL_STEP = 0.01;
const LABEL_FILL_DRIFT_MAX = 0.15;
const MIX_STEP = 0.01;
// The chart series, all from the look's two hues: the accent, the second, then shades of each
// (a step of OKLCH lightness away from the page) and neighbours of the accent's hue, so a chart
// reads as this look's and never as a shared rainbow.
interface SeriesStep {
  from: "accent" | "second";
  // OKLCH lightness, toward the contrast end: darker on a light look, lighter on a dark one.
  shade: number;
  // Degrees of OKLCH hue round the wheel.
  turn: number;
}

const SERIES_STEPS: readonly SeriesStep[] = [
  { from: "accent", shade: 0, turn: 0 },
  { from: "second", shade: 0, turn: 0 },
  { from: "accent", shade: 0.14, turn: 0 },
  { from: "second", shade: 0.14, turn: 0 },
  { from: "accent", shade: 0.06, turn: 35 },
  { from: "accent", shade: 0.06, turn: -35 },
  { from: "accent", shade: 0.26, turn: 0 },
  { from: "second", shade: 0.26, turn: 0 },
];
const STORY_GROUND_COUNT = 5;
// OKLCH chroma under which an accent reads as a grey or a near-black, with no hue of its own.
const GREY_ACCENT_CHROMA = 0.03;
// The OKLCH lightness a chart series keeps inside, short of black and white.
const SERIES_LIGHTNESS = { min: 0.12, max: 0.96 };
// How far a primary button's hover moves from it.
const PRIMARY_HOVER = 0.15;
// OKLCH lightness under which an accent is an ink, as an internal app's is: a filled button in it
// reads as a heavy black block, so the primary takes the second hue, or the accent lifted to a
// mid-tone when the second is a grey too.
const INK_ACCENT_LIGHTNESS = 0.3;
const LIFTED_PRIMARY_LIGHTNESS = 0.52;
// How much of a hue tints the card for the picked row and a checked state: the accent's, or for an
// ink accent a wash of the second, since a mix of ink is a grey that reads as a heavy fill. When the
// second is a grey too, a little of the ink.
const ACCENT_TINT = { light: 0.12, dark: 0.2 };
const SECOND_WASH = 0.1;
const INK_WASH = 0.05;

// The page and the fill inside cards (hover, skeleton, empty), as OKLCH lightness, and the white
// cards on them. Every ground stays near-neutral, so the color is in the content: a light page sits
// at L 0.967, where a neutral ground is #F4F4F2, and the darkest light ground at L 0.94, as on
// Metabase's own data app demos. A dark look's cards are a lifted step.
interface GroundSteps {
  page: number;
  fill: number;
  card: number;
}

const GROUND_STEPS: Record<Band, GroundSteps> = {
  light: { page: 0.967, fill: 0.95, card: 1 },
  mid: { page: 0.945, fill: 0.955, card: 1 },
  white: { page: 1, fill: 0.97, card: 1 },
  dark: { page: 0.262, fill: 0.28, card: 0.31 },
};
// How far a ground leans warm or cool, as OKLCH chroma and hue. Neutral is paper, a trace of
// yellow that keeps the page from reading as a screen's grey.
export const GROUND_CHROMA = 0.006;
interface GroundLean {
  c: number;
  h: number;
}
const GROUND_LEANS: Record<GroundTone, GroundLean> = {
  warm: { c: GROUND_CHROMA, h: 75 },
  cool: { c: GROUND_CHROMA, h: 255 },
  neutral: { c: 0.0026, h: 106 },
};
// How much of the accent tints a "tint" top bar.
const TINT_SHELL = { light: 0.1, dark: 0.2 };

const SANS =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SERIF =
  'Charter, "Bitstream Charter", "Iowan Old Style", "Palatino Linotype", Georgia, serif';
const HUMANIST = '"Avenir Next", Avenir, "Segoe UI", "Helvetica Neue", system-ui, sans-serif';
const ROUNDED = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", system-ui, sans-serif';
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

interface TypeSet {
  body: string;
  display: string;
  // A long read's and a deck's headlines and reading column.
  story: string;
  displayWeight: string;
  displayTracking: string;
}

const TYPE_SETS: Record<TypeName, TypeSet> = {
  sans: {
    body: SANS,
    display: SANS,
    story: SANS,
    displayWeight: "700",
    displayTracking: "-0.01em",
  },
  grotesk: {
    body: SANS,
    display: SANS,
    story: SANS,
    displayWeight: "800",
    displayTracking: "-0.025em",
  },
  humanist: {
    body: HUMANIST,
    display: HUMANIST,
    story: HUMANIST,
    displayWeight: "700",
    displayTracking: "-0.005em",
  },
  editorial: {
    body: SANS,
    display: SERIF,
    story: SERIF,
    displayWeight: "600",
    displayTracking: "0",
  },
  serif: { body: SERIF, display: SERIF, story: SERIF, displayWeight: "600", displayTracking: "0" },
  rounded: {
    body: ROUNDED,
    display: ROUNDED,
    story: ROUNDED,
    displayWeight: "800",
    displayTracking: "-0.01em",
  },
};

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) {
    throw new Error(`Write ${hex} as #RRGGBB`);
  }
  return [
    Number.parseInt(match[1], 16),
    Number.parseInt(match[2], 16),
    Number.parseInt(match[3], 16),
  ];
}

function toHex(rgb: Rgb): string {
  const pairs = rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0"));
  return `#${pairs.join("")}`.toUpperCase();
}

// `amount` 0 is `from`, 1 is `to`, mixed channel by channel.
export function mix(from: string, to: string, amount: number): string {
  const [a, b] = [parseHex(from), parseHex(to)];
  const channel = (index: number) => a[index] + (b[index] - a[index]) * amount;
  return toHex([channel(0), channel(1), channel(2)]);
}

export function luminance(hex: string): number {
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

// The HSL hue, 0 to 360.
export function hue(hex: string): number {
  const [red, green, blue] = parseHex(hex).map((channel) => channel / 255);
  const max = Math.max(red, green, blue);
  const chroma = max - Math.min(red, green, blue);
  if (chroma === 0) {
    return 0;
  }
  if (max === red) {
    return (((green - blue) / chroma + 6) % 6) * 60;
  }
  if (max === green) {
    return ((blue - red) / chroma + 2) * 60;
  }
  return ((red - green) / chroma + 4) * 60;
}

interface Oklch {
  l: number;
  c: number;
  h: number;
}

const toLinear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const fromLinear = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;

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

export function fromOklch({ l, c, h }: Oklch): string {
  const radians = (h * Math.PI) / 180;
  const [a, b] = [c * Math.cos(radians), c * Math.sin(radians)];
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
  const [red, green, blue] = linear.map(
    (value) => Math.min(1, Math.max(0, fromLinear(value))) * 255,
  );
  return toHex([red, green, blue]);
}

export interface Grounds {
  page: string;
  fill: string;
  card: string;
}

// The look's page, the fill inside its cards, and the cards, each leaning as the look's ground does.
export function deriveGrounds(seeds: LookSeeds): Grounds {
  const steps = GROUND_STEPS[seeds.band];
  const lean = GROUND_LEANS[seeds.ground];
  const at = (l: number) => (l >= 1 ? WHITE : fromOklch({ l, ...lean }));
  const light = modeOf(seeds.band) === "light";
  return {
    page: at(steps.page),
    fill: at(steps.fill),
    card: light ? WHITE : at(steps.card),
  };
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

// A filled control's fill, moved in OKLCH lightness at its own hue and chroma until one of its
// label candidates reads on it: deeper on a light look, so a mid orange takes a white label
// rather than black mud, lighter on a dark one. It stays put where a candidate already reads, and
// past a drift that would cost the hue its identity.
function labelledFill(fill: string, candidates: string[], light: boolean): string {
  if (candidates.some((candidate) => reads(candidate, fill))) {
    return fill;
  }
  const start = toOklch(fill);
  const direction = light ? -1 : 1;
  for (let drift = LABEL_FILL_STEP; drift <= LABEL_FILL_DRIFT_MAX; drift += LABEL_FILL_STEP) {
    const moved = fromOklch({ ...start, l: start.l + direction * drift });
    if (candidates.some((candidate) => reads(candidate, moved))) {
      return moved;
    }
  }
  return fill;
}

interface SeriesSeeds {
  accent: string;
  second: string;
}

// A near-black or grey accent has no hue to turn round, so its neighbours come off the second, and
// a shade that would pass black or white steps the other way.
function seriesColor({ from, shade, turn }: SeriesStep, seeds: SeriesSeeds, mode: Mode): string {
  const greyAccent = toOklch(seeds.accent).c < GREY_ACCENT_CHROMA;
  const { l, c, h } = toOklch(seeds[turn !== 0 && greyAccent ? "second" : from]);
  const toward = mode === "light" ? -1 : 1;
  const shaded = l + toward * shade;
  const inRange = shaded >= SERIES_LIGHTNESS.min && shaded <= SERIES_LIGHTNESS.max;
  return fromOklch({ l: inRange ? shaded : l - toward * shade, c, h: (h + turn + 360) % 360 });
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

interface PrimarySeeds {
  accent: string;
  second: string;
}

// The one filled button's color: the accent, or for an ink accent the second hue, or the accent
// lifted to a mid-tone; each moved only as far as it needs to show on the grounds.
function primaryFill(
  { accent, second }: PrimarySeeds,
  contrastEnd: string,
  grounds: string[],
): string {
  if (toOklch(accent).l >= INK_ACCENT_LIGHTNESS) {
    return accent;
  }
  if (toOklch(second).c >= GREY_ACCENT_CHROMA) {
    return reach(second, contrastEnd, grounds, NON_TEXT_TARGET);
  }
  const lifted = fromOklch({ ...toOklch(accent), l: LIFTED_PRIMARY_LIGHTNESS });
  return reach(lifted, contrastEnd, grounds, NON_TEXT_TARGET);
}

interface TintSeeds {
  accent: string;
  second: string;
  surface: string;
  light: boolean;
}

function accentTint({ accent, second, surface, light }: TintSeeds): string {
  if (toOklch(accent).l >= INK_ACCENT_LIGHTNESS) {
    return mix(surface, accent, light ? ACCENT_TINT.light : ACCENT_TINT.dark);
  }
  if (toOklch(second).c >= GREY_ACCENT_CHROMA) {
    return mix(surface, second, SECOND_WASH);
  }
  return mix(surface, accent, INK_WASH);
}

export function deriveTokens(seeds: LookSeeds) {
  const mode = modeOf(seeds.band);
  const light = mode === "light";
  const contrastEnd = light ? NEAR_BLACK : WHITE;
  const ink = light ? mix(NEAR_BLACK, seeds.accent, 0.1) : mix(NEAR_WHITE, seeds.accent, 0.06);

  // A near-neutral page, white cards lifted on a soft shadow, and the fill inside a card.
  const { page: ground, fill: surfaceSubtle, card: surface } = deriveGrounds(seeds);
  const surfaceHover = mix(surfaceSubtle, surface, 0.5);
  const border = mix(surface, ink, light ? 0.1 : 0.16);
  const borderStrong = reach(border, ink, [surface, surfaceSubtle], NON_TEXT_TARGET);
  const grounds = [ground, surface, surfaceSubtle];
  const textSecondary = reach(surfaceSubtle, ink, [...grounds, border], TEXT_TARGET);
  const shadowInk = light ? NEAR_BLACK : BLACK;

  // The accent keeps its seed's saturation for fills, buttons, the selection and the first chart
  // series, moved only as far as a mark needs to show on the grounds and a tinted bar. Accent text
  // takes the darker accent ink.
  const tintShell = (color: string) =>
    mix(surface, color, light ? TINT_SHELL.light : TINT_SHELL.dark);
  const accent = reach(
    seeds.accent,
    contrastEnd,
    [...grounds, tintShell(seeds.accent)],
    NON_TEXT_TARGET,
  );
  const accentSubtle = accentTint({ accent, second: seeds.second, surface, light });
  const accentInk = reach(accent, contrastEnd, [...grounds, accentSubtle], TEXT_TARGET);
  const labels = [WHITE, surface, ink, BLACK];
  const onAccent = readableOn(accent, labels);
  const primary = labelledFill(
    primaryFill({ accent, second: seeds.second }, contrastEnd, grounds),
    labels,
    light,
  );
  const onPrimary = readableOn(primary, labels);
  // A primary button's hover lifts toward its card while its label still reads, and otherwise
  // deepens toward the contrast end.
  const lifted = mix(primary, surface, PRIMARY_HOVER);
  const primaryHover =
    contrast(onPrimary, lifted) >= TEXT_TARGET ? lifted : mix(primary, contrastEnd, PRIMARY_HOVER);

  const shellByStyle: Record<Shell, string> = {
    quiet: surface,
    tint: tintShell(accent),
    accent,
    deep: light ? mix(accent, NEAR_BLACK, 0.7) : mix(accent, ground, 0.78),
  };
  const shell = shellByStyle[seeds.shell];
  const onShell = readableOn(shell, [ink, surface, WHITE, BLACK]);
  const onShellMuted = reach(shell, onShell, [shell], TEXT_TARGET);
  // The app's mark and the current tab's underline: on a white or tinted bar, the primary's fill (the
  // accent, or the second hue for an ink accent) where it clears the bar, else the accent; the bar's
  // own text on a colored one.
  const shellIsColored = seeds.shell === "accent" || (seeds.shell === "deep" && light);
  const primaryMarks = contrast(primary, shell) >= NON_TEXT_CONTRAST;
  const quietMark = primaryMarks ? primary : accent;
  const onQuietMark = primaryMarks ? onPrimary : onAccent;
  const mark = shellIsColored ? onShell : quietMark;
  const onMark = shellIsColored ? shell : onQuietMark;

  // A state splits as the accent does: its fill draws dots, bars and chart series, moved only as
  // far as a mark needs to show on the grounds, and its text takes the ink, on a pale chip of the
  // fill's hue.
  const toneSeeds = TONE_SEEDS[mode];
  const chipTint = light ? 0.16 : 0.22;
  function tone(seed: string) {
    const fill = reach(seed, contrastEnd, grounds, NON_TEXT_TARGET);
    const subtle = mix(surface, fill, chipTint);
    return { fill, ink: reach(fill, contrastEnd, [...grounds, subtle], TEXT_TARGET), subtle };
  }
  const positive = tone(toneSeeds.positive);
  const warning = tone(toneSeeds.warning);
  const negative = tone(toneSeeds.negative);

  const onIdentity = light ? WHITE : ground;
  const identity = IDENTITY_SEEDS[mode].map((hueSeed) =>
    reach(hueSeed, light ? BLACK : WHITE, [onIdentity], TEXT_TARGET),
  );

  const charts = SERIES_STEPS.map((step) =>
    reach(
      seriesColor(step, { accent, second: seeds.second }, mode),
      contrastEnd,
      [surface],
      NON_TEXT_TARGET,
    ),
  );
  const hues = Object.fromEntries(
    Object.entries(CATEGORY_SEEDS).map(([name, seed]) => [
      name,
      reach(seed, contrastEnd, [surface], NON_TEXT_TARGET),
    ]),
  );

  // A story fills its cards and title slides whole: the accent, a pale and a deep chart color,
  // another pale one, and the ink's own ground.
  const inks = [ink, surface, WHITE, NEAR_BLACK, BLACK];
  const storyGrounds: StoryGround[] = [
    storyGround("accent", accent, inks),
    storyGround("pale", mix(charts[1], WHITE, light ? 0.55 : 0.35), inks),
    storyGround("deep", mix(charts[2], NEAR_BLACK, 0.45), inks),
    storyGround("soft", mix(charts[3], WHITE, light ? 0.6 : 0.4), inks),
    storyGround("ink", light ? mix(NEAR_BLACK, accent, 0.25) : surface, inks),
  ].slice(0, STORY_GROUND_COUNT);

  const type = TYPE_SETS[seeds.type];

  return {
    look: seeds.name,
    mode,

    fontSans: type.body,
    fontDisplay: type.display,
    fontStory: type.story,
    fontMono: MONO,
    displayWeight: type.displayWeight,
    displayTracking: type.displayTracking,
    radiusControl: "8px",
    radiusPanel: "16px",

    bg: ground,
    surface,
    surfaceSubtle,
    surfaceHover,
    border,
    borderStrong,
    shadowInk,

    shell,
    onShell,
    onShellMuted,
    mark,
    onMark,

    text: ink,
    textSecondary,

    // The one filled button per region, in the accent's hue, or the second's when the accent is an
    // ink; the accent marks the selection and state, nothing else.
    primary,
    primaryHover,
    onPrimary,
    accent,
    accentSubtle,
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

export function rootStyle(tokens: Tokens): TokenStyle {
  return {
    colorScheme: tokens.mode,
    "--font-sans": tokens.fontSans,
    "--font-display": tokens.fontDisplay,
    "--font-story": tokens.fontStory,
    "--font-mono": tokens.fontMono,
    "--display-weight": tokens.displayWeight,
    "--display-tracking": tokens.displayTracking,
    "--radius-control": tokens.radiusControl,
    "--radius-panel": tokens.radiusPanel,
    "--app-bg": tokens.bg,
    "--app-surface": tokens.surface,
    "--app-surface-subtle": tokens.surfaceSubtle,
    "--app-surface-hover": tokens.surfaceHover,
    "--app-border": tokens.border,
    "--app-border-strong": tokens.borderStrong,
    "--app-shadow-ink": tokens.shadowInk,
    "--app-shell": tokens.shell,
    "--app-on-shell": tokens.onShell,
    "--app-on-shell-muted": tokens.onShellMuted,
    "--app-mark": tokens.mark,
    "--app-on-mark": tokens.onMark,
    "--app-text": tokens.text,
    "--app-text-secondary": tokens.textSecondary,
    "--app-primary": tokens.primary,
    "--app-primary-hover": tokens.primaryHover,
    "--app-on-primary": tokens.onPrimary,
    "--app-accent": tokens.accent,
    "--app-accent-subtle": tokens.accentSubtle,
    "--app-accent-ink": tokens.accentInk,
    "--app-on-accent": tokens.onAccent,
    "--app-positive": tokens.positive,
    "--app-positive-subtle": tokens.positiveSubtle,
    "--app-positive-ink": tokens.positiveInk,
    "--app-warning": tokens.warning,
    "--app-warning-subtle": tokens.warningSubtle,
    "--app-warning-ink": tokens.warningInk,
    "--app-negative": tokens.negative,
    "--app-negative-subtle": tokens.negativeSubtle,
    "--app-negative-ink": tokens.negativeInk,
    "--app-on-identity": tokens.onIdentity,
    "--story-paper": tokens.storyPaper,
    "--story-ink": tokens.storyInk,
    "--story-ink-muted": tokens.storyInkMuted,
  };
}

export const tokens = deriveTokens(look);
export const rootTokenStyle = rootStyle(tokens);
