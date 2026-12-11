import { describe, expect, it } from "vitest";

import { look } from "./look";
import { STOCK_SWATCHES } from "./test/stock-swatches";
import { BANDS, GROUNDS, SHELLS, TYPES, modeOf } from "./palette";
import type { Band, GroundTone, LookSeeds } from "./palette";
import {
  APCA_TEXT_MIN,
  GROUND_CHROMA,
  NON_TEXT_CONTRAST,
  TEXT_CONTRAST,
  apcaContrast,
  contrast,
  deriveTokens,
  fromOklch,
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
// The near-white page of Metabase's own sample data app, which a light neutral look lays.
const PAPER = "#F4F4F2";
// The one tint a white look lays inside its cards, on its selected row and in a tinted bar.
const WHITE_TINT = "#F5F5F3";
// CIE L* points between a primary button and its hover.
const MIN_HOVER_GAP = 3;
// An internal app's accent: a near-black ink, as OKLCH.
const NEAR_BLACK_ACCENT = { l: 0.22, c: 0.012, h: 260 };
// A filled button darker than this, OKLCH lightness, reads as a heavy black block.
const INK_ACCENT_MAX_L = 0.3;
// The tint an ink accent lays on a light card: a wash, never a grey fill, and still a tint.
const INK_TINT_MIN_L = 0.94;
const TINT_MIN_STEP = 0.02;
// A muddy mid-tone (taupe, mushroom, dusty grey) reads as weak: OKLCH lightness in this band with
// chroma under the floor. The bounds are Impeccable's palette rule.
const MUDDY = { minL: 0.45, maxL: 0.72, maxChroma: 0.1 };
// Accents the probes below try, round the wheel in OKLCH, and the second hue's turn from each.
const PROBE_HUE_STEP = 30;
const PROBE_SECOND_TURN = 150;
// How far round the OKLCH wheel a chart series may sit from the accent's or the second's hue: the
// neighbours tokens.ts turns to, with slack for the shift a contrast nudge makes.
const MAX_SERIES_HUE_TURN = 45;
const PROBE_ACCENT = { light: { l: 0.6, c: 0.16 }, dark: { l: 0.78, c: 0.13 } };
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

// Probe looks: every band, ground and shell, with accents round the wheel, so tokens.ts reads for any
// look an agent composes, not only the one src/look.ts holds now. A light or mid ground never
// leans warm: that is cream.
const PROBES: LookSeeds[] = BANDS.flatMap((band) =>
  GROUNDS.filter((ground) => band === "dark" || ground !== "warm").flatMap((ground) =>
    SHELLS.flatMap((shell) =>
      Array.from({ length: 360 / PROBE_HUE_STEP }, (_, step) => step * PROBE_HUE_STEP).map(
        (h, index) => probe(band, ground, shell, h, TYPES[index % TYPES.length]),
      ),
    ),
  ),
);

// Internal apps' neutral looks: a near-black accent, the second hue round the wheel as the one
// highlight, on the white and light bands.
const NEUTRAL_PROBES: LookSeeds[] = (["white", "light"] as const).flatMap((band) =>
  (["neutral", "cool"] as const).flatMap((ground) =>
    SHELLS.flatMap((shell) =>
      Array.from({ length: 360 / PROBE_HUE_STEP }, (_, step) => step * PROBE_HUE_STEP).map(
        (h): LookSeeds => ({
          name: `${band} ${ground} ${shell} near-black ${h}`,
          band,
          ground,
          accent: fromOklch(NEAR_BLACK_ACCENT),
          second: fromOklch({ ...PROBE_ACCENT.light, h }),
          shell,
          type: "sans",
        }),
      ),
    ),
  ),
);

function probe(
  band: Band,
  ground: GroundTone,
  shell: LookSeeds["shell"],
  h: number,
  type: LookSeeds["type"],
): LookSeeds {
  const { l, c } = PROBE_ACCENT[modeOf(band)];
  return {
    name: `${band} ${ground} ${shell} ${h}`,
    band,
    ground,
    accent: fromOklch({ l, c, h }),
    second: fromOklch({ l, c, h: (h + PROBE_SECOND_TURN) % 360 }),
    shell,
    type,
  };
}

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
function groundAndToneProblems(seeds: LookSeeds): string[] {
  return [
    ...creamGrounds(seeds).map((ground) => `cream ${ground}`),
    ...nearNeutral(seeds).map((ground) => `tinted ${ground}`),
    ...lightGroundsOff(seeds),
    ...darkPageOff(seeds),
    ...warningOff(seeds),
    ...tonesClose(seeds),
  ];
}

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

  it("keeps its grounds near-neutral, its states apart, and its warning amber", () => {
    expect(groundAndToneProblems(look)).toEqual([]);
  });

  it("takes no accent or second hue copied from a stock palette", () => {
    expect(
      [look.accent, look.second].filter((hex) => STOCK_SWATCHES.has(hex.toUpperCase())),
    ).toEqual([]);
  });

  it("takes no muddy mid-tone accent or second hue", () => {
    expect([look.accent, look.second].filter(isMuddy)).toEqual([]);
  });

  it("draws its chart series from its own accent and second hue, never a shared rainbow", () => {
    const off = tokens.charts.filter(
      (color) =>
        hueDistance(color, look.accent) > MAX_SERIES_HUE_TURN &&
        hueDistance(color, look.second) > MAX_SERIES_HUE_TURN,
    );
    expect([tokens.charts[0], off]).toEqual([tokens.accent, []]);
  });
});

describe("tokens.ts, for any composed look", () => {
  it("reads in every band, ground and shell, with accents round the wheel or near-black", () => {
    const failing = [...PROBES, ...NEUTRAL_PROBES]
      .map((seeds) => ({
        look: seeds.name,
        problems: problems(deriveTokens(seeds)),
      }))
      .filter((entry) => entry.problems.length > 0);
    expect(failing).toEqual([]);
  });

  it("keeps every band's and ground's grounds near-neutral and never cream, its states apart, its warning amber", () => {
    // Grounds and state fills follow the band and ground alone, so one probe of each will do.
    const grounds = PROBES.filter((seeds) => seeds.shell === "quiet" && seeds.name.endsWith(" 0"));
    const failing = grounds
      .map((seeds) => ({
        look: seeds.name,
        problems: groundAndToneProblems(seeds),
      }))
      .filter((entry) => entry.problems.length > 0);
    expect([GROUND_CHROMA <= MAX_GROUND_CHROMA, failing]).toEqual([true, []]);
  });

  it("fills an ink accent's primary button with a hue, never a near-black block", () => {
    const heavy = NEUTRAL_PROBES.map((seeds) => deriveTokens(seeds))
      .filter((tokens) => toOklch(tokens.primary).l < INK_ACCENT_MAX_L)
      .map((tokens) => tokens.look);
    expect(heavy).toEqual([]);
  });

  it("labels every primary button by both of check:render's floors, WCAG 2's ratio and APCA's", () => {
    const muddy = [...PROBES, ...NEUTRAL_PROBES]
      .map((seeds) => deriveTokens(seeds))
      .filter(
        (tokens) =>
          contrast(tokens.onPrimary, tokens.primary) < TEXT_CONTRAST ||
          apcaContrast(tokens.onPrimary, tokens.primary) < APCA_TEXT_MIN,
      )
      .map((tokens) => `${tokens.look}: ${tokens.onPrimary} on ${tokens.primary}`);
    expect(muddy).toEqual([]);
  });

  it("draws an ink accent's mark on a quiet bar in a hue, never a near-black square", () => {
    const heavy = NEUTRAL_PROBES.filter((seeds) => seeds.shell === "quiet")
      .map((seeds) => deriveTokens(seeds))
      .filter((tokens) => toOklch(tokens.mark).l < INK_ACCENT_MAX_L)
      .map((tokens) => tokens.look);
    expect(heavy).toEqual([]);
  });

  it("washes an ink accent's tint in a light hue, short of a grey fill but still a tint", () => {
    const heavy = NEUTRAL_PROBES.map((seeds) => deriveTokens(seeds))
      .filter((tokens) => {
        const tint = toOklch(tokens.accentSubtle).l;
        return tint < INK_TINT_MIN_L || toOklch(tokens.surface).l - tint < TINT_MIN_STEP;
      })
      .map((tokens) => tokens.look);
    expect(heavy).toEqual([]);
  });

  it("moves every primary button's hover clear of it", () => {
    const flat = [...PROBES, ...NEUTRAL_PROBES]
      .map((seeds) => deriveTokens(seeds))
      .filter(
        (tokens) =>
          Math.abs(lightness(tokens.primaryHover) - lightness(tokens.primary)) < MIN_HOVER_GAP,
      )
      .map((tokens) => tokens.look);
    expect(flat).toEqual([]);
  });

  it("lays a white look's page and cards white, with a neutral tint inside them", () => {
    const tokens = deriveTokens(probe("white", "neutral", "quiet", 250, "sans"));
    expect([tokens.bg, tokens.surface, tokens.surfaceSubtle]).toEqual([
      "#FFFFFF",
      "#FFFFFF",
      WHITE_TINT,
    ]);
  });

  it("lays a light neutral look on paper, #F4F4F2", () => {
    expect(deriveTokens(probe("light", "neutral", "quiet", 250, "sans")).bg).toBe(PAPER);
  });

  it("finds a light look leaning warm cream", () => {
    const warm = probe("light", "warm", "quiet", 250, "sans");
    expect(creamGrounds(warm).length).toBeGreaterThan(0);
  });
});
