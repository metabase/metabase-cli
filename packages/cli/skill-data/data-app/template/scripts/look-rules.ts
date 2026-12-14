// The look's own floor, which `npm run check:design` holds src/look.ts to: every token it derives
// reads on its ground, no ground is cream or tinted, the state fills part, and the accent and second
// are tuned, not stock or muddy, with the chart series round them.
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

// Stock swatches: the exact hexes of Open Color 1.9.1 (open-color.json), Tailwind CSS 3.4's default
// palette (lib/public/colors.js) and the Material Design 2014 palette (material-colors 1.2.6),
// read from each npm package. Black and white are left out. A look's accent or second copied from
// one of these is a stock pick, not a color tuned to the app; a near miss is not caught.

const OPEN_COLOR = (
  "087F5B 099268 0B7285 0C8599 0CA678 1098AD 12B886 15AABF 1864AB 1971C2 1C7ED6 20C997 " +
  "212529 228BE6 22B8CF 2B8A3E 2F9E44 339AF0 343A40 364FC7 37B24D 38D9A9 3B5BDB 3BC9DB " +
  "40C057 4263EB 495057 4C6EF5 4DABF7 51CF66 5C7CFA 5C940D 5F3DC4 63E6BE 66A80F 66D9E8 " +
  "6741D9 69DB7C 7048E8 748FFC 74B816 74C0FC 7950F2 82C91E 845EF7 862E9C 868E96 8CE99A " +
  "91A7FF 94D82D 96F2D7 9775FA 99E9F2 9C36B5 A5D8FF A61E4D A9E34B ADB5BD AE3EC9 B197FC " +
  "B2F2BB BAC8FF BE4BDB C0EB75 C2255C C3FAE8 C5F6FA C92A2A CC5DE8 CED4DA D0BFFF D0EBFF " +
  "D3F9D8 D6336C D8F5A2 D9480F DA77F2 DBE4FF DEE2E6 E03131 E3FAFC E599F7 E5DBFF E64980 " +
  "E67700 E6FCF5 E7F5FF E8590C E9ECEF E9FAC8 EBFBEE EDF2FF EEBEFA F03E3E F06595 F08C00 " +
  "F1F3F5 F3D9FA F3F0FF F4FCE3 F59F00 F76707 F783AC F8F0FC F8F9FA FA5252 FAA2C1 FAB005 " +
  "FCC2D7 FCC419 FD7E14 FF6B6B FF8787 FF922B FFA8A8 FFA94D FFC078 FFC9C9 FFD43B FFD8A8 " +
  "FFDEEB FFE066 FFE3E3 FFE8CC FFEC99 FFF0F6 FFF3BF FFF4E6 FFF5F5 FFF9DB"
).split(" ");

const TAILWIND = (
  "020617 022C22 0284C7 030712 0369A1 042F2E 047857 052E16 059669 064E3B 065F46 06B6D4 " +
  "075985 082F49 083344 0891B2 09090B 0A0A0A 0C0A09 0C4A6E 0D9488 0E7490 0EA5E9 0F172A " +
  "0F766E 10B981 111827 115E59 134E4A 14532D 14B8A6 155E75 15803D 164E63 166534 16A34A " +
  "171717 172554 18181B 1A2E05 1C1917 1D4ED8 1E1B4B 1E293B 1E3A8A 1E40AF 1F2937 22C55E " +
  "22D3EE 2563EB 262626 27272A 292524 2DD4BF 2E1065 312E81 334155 34D399 365314 3730A3 " +
  "374151 38BDF8 3B0764 3B82F6 3F3F46 3F6212 404040 422006 431407 4338CA 44403C 450A0A " +
  "451A03 475569 4A044E 4ADE80 4B5563 4C0519 4C1D95 4D7C0F 4F46E5 500724 525252 52525B " +
  "57534E 581C87 5B21B6 5EEAD4 60A5FA 6366F1 64748B 65A30D 67E8F9 6B21A8 6B7280 6D28D9 " +
  "6EE7B7 701A75 713F12 71717A 737373 78350F 78716C 7C2D12 7C3AED 7DD3FC 7E22CE 7F1D1D " +
  "818CF8 831843 84CC16 854D0E 86198F 86EFAC 881337 8B5CF6 92400E 9333EA 93C5FD 94A3B8 " +
  "991B1B 99F6E4 9A3412 9CA3AF 9D174D 9F1239 A16207 A1A1AA A21CAF A3A3A3 A3E635 A5B4FC " +
  "A5F3FC A78BFA A7F3D0 A855F7 A8A29E B45309 B91C1C BAE6FD BBF7D0 BE123C BE185D BEF264 " +
  "BFDBFE C026D3 C084FC C2410C C4B5FD C7D2FE CA8A04 CBD5E1 CCFBF1 CFFAFE D1D5DB D1FAE5 " +
  "D4D4D4 D4D4D8 D6D3D1 D8B4FE D946EF D97706 D9F99D DB2777 DBEAFE DC2626 DCFCE7 DDD6FE " +
  "E0E7FF E0F2FE E11D48 E2E8F0 E4E4E7 E5E5E5 E5E7EB E7E5E4 E879F9 E9D5FF EA580C EAB308 " +
  "EC4899 ECFCCB ECFDF5 ECFEFF EDE9FE EEF2FF EF4444 EFF6FF F0ABFC F0F9FF F0FDF4 F0FDFA " +
  "F1F5F9 F3E8FF F3F4F6 F43F5E F472B6 F4F4F5 F59E0B F5D0FE F5F3FF F5F5F4 F5F5F5 F7FEE7 " +
  "F87171 F8FAFC F97316 F9A8D4 F9FAFB FACC15 FAE8FF FAF5FF FAFAF9 FAFAFA FB7185 FB923C " +
  "FBBF24 FBCFE8 FCA5A5 FCD34D FCE7F3 FDA4AF FDBA74 FDE047 FDE68A FDF2F8 FDF4FF FECACA " +
  "FECDD3 FED7AA FEE2E2 FEF08A FEF2F2 FEF3C7 FEF9C3 FEFCE8 FFE4E6 FFEDD5 FFF1F2 FFF7ED " +
  "FFFBEB"
).split(" ");

const MATERIAL = (
  "004D40 006064 00695C 00796B 00838F 00897B 0091EA 009688 0097A7 00ACC1 00B0FF 00B8D4 " +
  "00BCD4 00BFA5 00C853 00E5FF 00E676 01579B 0277BD 0288D1 039BE5 03A9F4 0D47A1 1565C0 " +
  "18FFFF 1976D2 1A237E 1B5E20 1DE9B6 1E88E5 212121 2196F3 263238 26A69A 26C6DA 283593 " +
  "2962FF 2979FF 29B6F6 2E7D32 303F9F 304FFE 311B92 33691E 37474F 388E3C 3949AB 3D5AFE " +
  "3E2723 3F51B5 40C4FF 424242 42A5F5 43A047 448AFF 4527A0 455A64 4A148C 4CAF50 4DB6AC " +
  "4DD0E1 4E342E 4FC3F7 512DA8 536DFE 546E7A 558B2F 5C6BC0 5D4037 5E35B1 607D8B 616161 " +
  "6200EA 64B5F6 64DD17 64FFDA 651FFF 66BB6A 673AB7 689F38 69F0AE 6A1B9A 6D4C41 757575 " +
  "76FF03 78909C 795548 7986CB 7B1FA2 7C4DFF 7CB342 7E57C2 80CBC4 80D8FF 80DEEA 81C784 " +
  "81D4FA 827717 82B1FF 84FFFF 880E4F 8BC34A 8C9EFF 8D6E63 8E24AA 90A4AE 90CAF9 9575CD " +
  "9C27B0 9CCC65 9E9D24 9E9E9E 9FA8DA A1887F A5D6A7 A7FFEB AA00FF AB47BC AD1457 AED581 " +
  "AEEA00 AFB42B B0BEC5 B2DFDB B2EBF2 B2FF59 B388FF B39DDB B3E5FC B71C1C B9F6CA BA68C8 " +
  "BBDEFB BCAAA4 BDBDBD BF360C C0CA33 C2185B C51162 C5CAE9 C5E1A5 C62828 C6FF00 C8E6C9 " +
  "CCFF90 CDDC39 CE93D8 CFD8DC D1C4E9 D32F2F D4E157 D50000 D500F9 D7CCC8 D81B60 D84315 " +
  "DCE775 DCEDC8 DD2C00 E040FB E0E0E0 E0F2F1 E0F7FA E1BEE7 E1F5FE E3F2FD E53935 E57373 " +
  "E64A19 E65100 E6EE9C E8EAF6 E8F5E9 E91E63 EA80FC EC407A ECEFF1 EDE7F6 EEEEEE EEFF41 " +
  "EF5350 EF6C00 EF9A9A EFEBE9 F06292 F0F4C3 F1F8E9 F3E5F5 F44336 F4511E F48FB1 F4FF81 " +
  "F50057 F57C00 F57F17 F5F5F5 F8BBD0 F9A825 F9FBE7 FAFAFA FB8C00 FBC02D FBE9E7 FCE4EC " +
  "FDD835 FF1744 FF3D00 FF4081 FF5252 FF5722 FF6D00 FF6E40 FF6F00 FF7043 FF80AB FF8A65 " +
  "FF8A80 FF8F00 FF9100 FF9800 FF9E80 FFA000 FFA726 FFAB00 FFAB40 FFAB91 FFB300 FFB74D " +
  "FFC107 FFC400 FFCA28 FFCC80 FFCCBC FFCDD2 FFD180 FFD54F FFD600 FFD740 FFE082 FFE0B2 " +
  "FFE57F FFEA00 FFEB3B FFEBEE FFECB3 FFEE58 FFF176 FFF3E0 FFF59D FFF8E1 FFF9C4 FFFDE7 " +
  "FFFF00 FFFF8D"
).split(" ");

const STOCK_SWATCHES: ReadonlySet<string> = new Set(
  [...OPEN_COLOR, ...TAILWIND, ...MATERIAL].map((hex) => `#${hex}`),
);

// CIE L* points between a card and what it sits on: below this they read as one layer.
const MIN_LAYER_GAP = 3;
const CHART_COUNT = 8;
// A dark page stays a muted color, never black.
const DARK_PAGE_LIGHTNESS = { min: 10, max: 25 };
// No light ground darker than Metabase's own data app demos.
const LIGHT_GROUND_MIN_L = 0.94;
// A ground leans warm or cool, never takes the accent's color: OKLCH chroma, with rounding slack.
export const MAX_GROUND_CHROMA = 0.007;
// A muddy mid-tone (taupe, mushroom, dusty grey) reads as weak: OKLCH lightness in this band with
// chroma under the floor. The bounds are Impeccable's palette rule.
const MUDDY = { minL: 0.45, maxL: 0.72, maxChroma: 0.1 };
// How far round the OKLCH wheel a chart series may sit from the accent's or the second's hue: the
// neighbours tokens.ts turns to, with slack for the shift a contrast nudge makes.
const MAX_SERIES_HUE_TURN = 45;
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
  const weakCharts = tokens.charts
    .filter((color) => contrast(color, tokens.surface) < NON_TEXT_CONTRAST)
    .map((color) => `chart ${color} on surface`);
  // A white page lays its cards on their shadow alone, so it is the tint that must read apart.
  const layerPairs: [ColorName, ColorName][] =
    tokens.bg === tokens.surface
      ? [["surfaceSubtle", "bg"]]
      : [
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

function isCream(ground: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((start) =>
    Number.parseInt(ground.slice(start, start + 2), 16),
  );
  return blue >= CREAM.minBlue && blue <= green && green <= red && red - blue >= CREAM.minWarmth;
}

export function creamGrounds(seeds: LookSeeds): string[] {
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

function hueDistance(first: string, second: string): number {
  const gap = Math.abs(toOklch(first).h - toOklch(second).h);
  return Math.min(gap, 360 - gap);
}

function isMuddy(hex: string): boolean {
  const { l, c } = toOklch(hex);
  return l >= MUDDY.minL && l <= MUDDY.maxL && c < MUDDY.maxChroma;
}

function nearNeutral(seeds: LookSeeds): string[] {
  const tokens = deriveTokens(seeds);
  return [tokens.bg, tokens.surfaceSubtle, tokens.surface].filter(
    (ground) => toOklch(ground).c > MAX_GROUND_CHROMA,
  );
}

function lightGroundsOff(seeds: LookSeeds): string[] {
  if (seeds.band === "dark") {
    return [];
  }
  const tokens = deriveTokens(seeds);
  const dark = [tokens.bg, tokens.surfaceSubtle].filter(
    (ground) => toOklch(ground).l < LIGHT_GROUND_MIN_L,
  );
  return tokens.surface === "#FFFFFF" ? dark : [...dark, `card ${tokens.surface}`];
}

function darkPageOff(seeds: LookSeeds): string[] {
  if (seeds.band !== "dark") {
    return [];
  }
  const page = Math.round(lightness(deriveTokens(seeds).bg));
  return page < DARK_PAGE_LIGHTNESS.min || page > DARK_PAGE_LIGHTNESS.max
    ? [`page L* ${page}`]
    : [];
}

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

// Everything a look must hold beyond contrast, empty when it does.
export function groundAndToneProblems(seeds: LookSeeds): string[] {
  return [
    ...creamGrounds(seeds).map((ground) => `cream ${ground}`),
    ...nearNeutral(seeds).map((ground) => `tinted ${ground}`),
    ...lightGroundsOff(seeds),
    ...darkPageOff(seeds),
    ...warningOff(seeds),
    ...tonesClose(seeds),
  ];
}

// Each way src/look.ts misses the floor, as findings on its `export const look` line.
export function checkLook(seeds: LookSeeds, text: string): Finding[] {
  const line = text.split("\n").findIndex((row) => row.startsWith("export const look")) + 1;
  const tokens = deriveTokens(seeds);
  const seedHues = [seeds.accent, seeds.second];
  const offSeries = tokens.charts.filter((color) =>
    seedHues.every((hue) => hueDistance(color, hue) > MAX_SERIES_HUE_TURN),
  );
  const groups = [
    { label: "Its tokens don't read", problems: tokenProblems(tokens) },
    { label: "Its grounds or state fills are off", problems: groundAndToneProblems(seeds) },
    {
      label: "A seed copied from a stock palette",
      problems: seedHues.filter((hex) => STOCK_SWATCHES.has(hex.toUpperCase())),
    },
    { label: "A muddy mid-tone seed", problems: seedHues.filter(isMuddy) },
    { label: "Chart series off its own hues", problems: offSeries },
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
