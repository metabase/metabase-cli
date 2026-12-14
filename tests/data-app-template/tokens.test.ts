import { describe, expect, it } from "vitest";

import {
  MAX_GROUND_CHROMA,
  creamGrounds,
  groundAndToneProblems,
  tokenProblems,
} from "../../packages/cli/skill-data/data-app/template/scripts/look-rules";
import {
  BANDS,
  GROUNDS,
  SHELLS,
  TYPES,
  modeOf,
} from "../../packages/cli/skill-data/data-app/template/src/kit/palette";
import type {
  Band,
  GroundTone,
  LookSeeds,
} from "../../packages/cli/skill-data/data-app/template/src/kit/palette";
import {
  APCA_TEXT_MIN,
  GROUND_CHROMA,
  TEXT_CONTRAST,
  apcaContrast,
  contrast,
  deriveTokens,
  fromOklch,
  lightness,
  toOklch,
} from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";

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
// Accents the probes below try, round the wheel in OKLCH, and the second hue's turn from each.
const PROBE_HUE_STEP = 30;
const PROBE_SECOND_TURN = 150;
const PROBE_ACCENT = { light: { l: 0.6, c: 0.16 }, dark: { l: 0.78, c: 0.13 } };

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

describe("tokens.ts, for any composed look", () => {
  it("reads in every band, ground and shell, with accents round the wheel or near-black", () => {
    const failing = [...PROBES, ...NEUTRAL_PROBES]
      .map((seeds) => ({
        look: seeds.name,
        problems: tokenProblems(deriveTokens(seeds)),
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
