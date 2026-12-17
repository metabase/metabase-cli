import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  SHADE_RATIO,
  breakoutShades,
  contrast,
} from "../../packages/cli/skill-data/data-app/template/src/kit/color";
import { BROWN, WHITE } from "../../packages/cli/skill-data/data-app/template/src/kit/palette";
import {
  METABASE_TOKENS,
  TEXT_CONTRAST,
  deriveTokens,
  fontFaceRules,
  reads,
} from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import type { Tokens } from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import {
  lookFromInstance,
  readInstanceLook,
} from "../../packages/cli/skill-data/data-app/template/scripts/instance-look";

const LATO = 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif';

function brandTokens(brand: string): Tokens {
  const read = JSON.stringify({ "application-colors": { brand } });
  return deriveTokens(lookFromInstance(readInstanceLook(read), null));
}

describe("deriveTokens", () => {
  it("gives Metabase's own appearance, token for token, where the instance sets no brand", () => {
    expect(deriveTokens(look)).toEqual({
      mode: "light",
      radiusControl: "8px",
      bg: "#F9F9FA",
      surface: "#FFFFFF",
      surfaceSubtle: "#F2F2F3",
      surfaceHover: "#F8F8F9",
      border: "#DCDFE0",
      borderStrong: "#828A8F",
      shadowInk: "#1C1B1A",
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
      accent: "#509EE3",
      accentSubtle: "#DCECF9",
      accentHover: "#F3F8FD",
      accentInk: "#386C99",
      focus: "#1871BF",
      accentLine: "#4896DB",
      onAccent: "#1C1B1A",
      primary: "#3B75A7",
      onPrimary: "#FFFFFF",
      mark: "#3B75A7",
      onMark: "#FFFFFF",
      textSecondarySelected: "#5F6971",
      fontSans: LATO,
      fontDisplay: LATO,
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
      breakout: [
        "#509EE3",
        "#88BF4D",
        "#A989C5",
        "#EF8C8C",
        "#F9D45C",
        "#F2A86F",
        "#98D9D9",
        "#7172AD",
      ],
      hues: {
        red: "#C2504A",
        orange: "#D07A3A",
        amber: "#B48B2C",
        yellow: "#A39233",
        green: "#5E9A55",
        teal: "#3E9A93",
        blue: "#4A7FBF",
        purple: "#8466B5",
        pink: "#C2608F",
        brown: "#8A5A3B",
        tan: "#A98C6B",
        grey: "#8A8F98",
      },
      storyPaper: "#F9F9FA",
      storyInk: "#2F3C45",
      storyInkMuted: "#656F76",
    });
  });

  it("sets every text ink of Metabase's own look at 4.5:1 or more on the selected tint", () => {
    const metabase = deriveTokens(look);
    const inks = [
      metabase.text,
      metabase.textSecondarySelected,
      metabase.accentInk,
      metabase.positiveInk,
      metabase.warningInk,
      metabase.negativeInk,
    ];
    expect(inks.filter((ink) => contrast(ink, metabase.accentSubtle) < TEXT_CONTRAST)).toEqual([]);
  });

  it("draws a brand's focus ring in its accent ink", () => {
    const teal = brandTokens("#1A6B54");
    expect([teal.accentInk, teal.focus]).toEqual(["#1A6B54", "#1A6B54"]);
  });

  it("tints the selected row and a row's hover as Metabase tints its own, for its own brand", () => {
    const blue = deriveTokens({ ...look, brand: "#509EE3" });
    expect([blue.accentSubtle, blue.accentHover]).toEqual(["#DCECF9", "#F3F8FD"]);
  });

  it("deepens secondary text on a brand's selected tint until it reads there", () => {
    const green = brandTokens("#1A6B54");
    expect({
      textSecondarySelected: green.textSecondarySelected,
      reads: contrast(green.textSecondarySelected, green.accentSubtle) >= TEXT_CONTRAST,
    }).toEqual({ textSecondarySelected: "#58626A", reads: true });
  });

  it("fills a shape with a pale brand as it is, and deepens its text and its series until they read", () => {
    const yellow = brandTokens("#FFCC00");
    const grounds = [yellow.bg, yellow.surface, yellow.accentSubtle];
    expect({
      accent: yellow.accent,
      primary: yellow.primary,
      mark: yellow.mark,
      firstSeries: yellow.charts[0],
      accentInk: yellow.accentInk,
      accentLine: yellow.accentLine,
      inkReadsOnEveryGround: grounds.every(
        (ground) => contrast(yellow.accentInk, ground) >= TEXT_CONTRAST,
      ),
      labelReadsOnTheButton: contrast(yellow.onPrimary, yellow.primary) >= TEXT_CONTRAST,
    }).toEqual({
      accent: "#FFCC00",
      primary: "#FFCC00",
      mark: "#FFCC00",
      firstSeries: "#BC8A00",
      accentInk: "#6F6930",
      accentLine: "#BC8A00",
      inkReadsOnEveryGround: true,
      labelReadsOnTheButton: true,
    });
  });

  it("keeps the selected tint at least 1.2:1 off the surface, however pale the brand", () => {
    const tints = ["#FFF59D", "#FFFFFF"].map((brand) => brandTokens(brand));
    expect(
      tints.map(({ accent, accentSubtle, surface }) => ({
        accent,
        shows: contrast(accentSubtle, surface) >= 1.2,
      })),
    ).toEqual([
      { accent: "#FFF59D", shows: true },
      { accent: "#FFFFFF", shows: true },
    ]);
  });

  it("deepens a pale yellow's line toward brown, past the olive of its vivid", () => {
    expect(brandTokens("#FFEB99").accentLine).toBe("#AD8D57");
  });

  it("draws thin lines in the brand itself where it shows on the panel", () => {
    expect(brandTokens("#1A6B54").accentLine).toBe("#1A6B54");
  });

  it("labels a dark brand's button, mark and accent in white", () => {
    const slate = brandTokens("#1E293B");
    expect([slate.onPrimary, slate.onMark, slate.onAccent]).toEqual([
      "#FFFFFF",
      "#FFFFFF",
      "#FFFFFF",
    ]);
  });

  it("labels a mid-tone brand that neither white nor near-black reads on to WCAG 2's ratio", () => {
    const pink = brandTokens("#D14E89");
    expect({
      primary: pink.primary,
      onPrimary: pink.onPrimary,
      wcag: contrast(pink.onPrimary, pink.primary) >= TEXT_CONTRAST,
    }).toEqual({ primary: "#D14E89", onPrimary: "#000000", wcag: true });
  });

  it("labels a fill in black where near-black clears WCAG 2's ratio but not APCA's Lc 45", () => {
    const blue = brandTokens("#0088FF");
    expect({
      onPrimary: blue.onPrimary,
      nearBlackClearsRatio: contrast("#1C1B1A", blue.primary) >= TEXT_CONTRAST,
    }).toEqual({ onPrimary: "#000000", nearBlackClearsRatio: true });
  });

  const dark = {
    ...METABASE_TOKENS,
    mode: "dark",
    bg: "#15161A",
    surface: "#1E2026",
    text: "#F2F2F3",
  };

  it("lightens the brand's text instead, where the app's own grounds are dark", () => {
    const { accentInk, accentSubtle } = deriveTokens({ ...look, brand: "#1A6B54" }, dark);
    expect(
      [dark.bg, dark.surface, accentSubtle].map(
        (ground) => contrast(accentInk, ground) >= TEXT_CONTRAST,
      ),
    ).toEqual([true, true, true]);
  });

  it("lightens a dark app's text inks until they clear APCA's Lc 45 as well as the ratio", () => {
    const green = deriveTokens({ ...look, brand: "#1A6B54" }, dark);
    const grounds = [dark.bg, dark.surface, green.accentSubtle];
    expect({
      accentInk: green.accentInk,
      inkReads: grounds.every((ground) => reads(green.accentInk, ground)),
      textSecondarySelected: green.textSecondarySelected,
      secondaryReads: reads(green.textSecondarySelected, green.accentSubtle),
    }).toEqual({
      accentInk: "#7BA89C",
      inkReads: true,
      textSecondarySelected: "#999FA4",
      secondaryReads: true,
    });
  });

  it("derives Metabase's own brand tokens against a dark app's grounds, where the instance sets no brand", () => {
    const metabase = deriveTokens(look, dark);
    expect({
      accentSubtle: metabase.accentSubtle,
      accentInk: metabase.accentInk,
      primary: metabase.primary,
      onPrimary: metabase.onPrimary,
      inkReads: [dark.bg, dark.surface, metabase.accentSubtle].every(
        (ground) => contrast(metabase.accentInk, ground) >= TEXT_CONTRAST,
      ),
      secondaryReadsOnTint:
        contrast(metabase.textSecondarySelected, metabase.accentSubtle) >= TEXT_CONTRAST,
    }).toEqual({
      accentSubtle: "#28394C",
      accentInk: "#63A8E5",
      primary: "#509EE3",
      onPrimary: "#1C1B1A",
      inkReads: true,
      secondaryReadsOnTint: true,
    });
  });
});

describe("breakoutShades", () => {
  it("ends a yellow's path at a brown past the deepest shade, so no two shades meet on it", () => {
    expect(contrast(BROWN, WHITE)).toBeGreaterThan(SHADE_RATIO.max);
  });

  it("deepens a yellow toward amber and brown, and Metabase's blue toward black", () => {
    expect([breakoutShades("#FFCC00"), breakoutShades("#509EE3")]).toEqual([
      ["#FFCC00", "#D19F00", "#A97700", "#875600"],
      ["#509EE3", "#2B79BE", "#98C6EE", "#09579C"],
    ]);
  });

  it("deepens a pale yellow toward brown, past the olive of its vivid", () => {
    expect(breakoutShades("#FFEB99")).toEqual(["#FFEB99", "#D3B976", "#AD8D57", "#8E6A3F"]);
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
