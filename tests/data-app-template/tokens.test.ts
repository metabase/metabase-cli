import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  METABASE_TOKENS,
  TEXT_CONTRAST,
  breakoutShades,
  contrast,
  deriveTokens,
  fontFaceRules,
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
      surfaceSubtle: "#F1F1F3",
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

  it("tints the selected row and a row's hover as Metabase tints its own, for its own brand", () => {
    const blue = brandTokens("#509EE3");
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
      accentInk: "#786E2D",
      accentLine: "#BC8A00",
      inkReadsOnEveryGround: true,
      labelReadsOnTheButton: true,
    });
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

  it("lightens the brand's text instead, where the app's own grounds are dark", () => {
    const dark = {
      ...METABASE_TOKENS,
      bg: "#15161A",
      surface: "#1E2026",
      text: "#F2F2F3",
    };
    const { accentInk, accentSubtle } = deriveTokens({ ...look, brand: "#1A6B54" }, dark);
    expect(
      [dark.bg, dark.surface, accentSubtle].map(
        (ground) => contrast(accentInk, ground) >= TEXT_CONTRAST,
      ),
    ).toEqual([true, true, true]);
  });
});

describe("breakoutShades", () => {
  it("deepens a yellow toward amber and brown, and every other hue toward black", () => {
    expect([breakoutShades("#FFCC00"), breakoutShades("#509EE3")]).toEqual([
      ["#FFCC00", "#D19F00", "#A97700", "#875600"],
      ["#509EE3", "#2B79BE", "#98C6EE", "#09579C"],
    ]);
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
