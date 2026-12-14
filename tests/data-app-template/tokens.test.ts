import { describe, expect, it } from "vitest";

import { tokenProblems } from "../../packages/cli/skill-data/data-app/template/scripts/look-rules";
import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  APCA_TEXT_MIN,
  TEXT_CONTRAST,
  apcaContrast,
  contrast,
  deriveTokens,
  lightness,
} from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";

// Metabase's own selected background (`brand-hover`), row hover (`brand-hover-light`) and subtle
// surface (`bg-light`).
const METABASE_SELECTED = "#DAEBF9";
const METABASE_HOVER = "#F3F8FD";
const METABASE_SUBTLE = "#F2F2F3";
// CIE L* points a derived tint may sit from Metabase's own.
const MAX_TINT_DRIFT = 1;
// CIE L* points between a primary button and its hover.
const MIN_HOVER_GAP = 3;

const tokens = deriveTokens(look);

describe("tokens.ts, for Metabase's look", () => {
  it("keeps Metabase's colors and font as src/look.ts gives them", () => {
    expect({
      bg: tokens.bg,
      surface: tokens.surface,
      border: tokens.border,
      text: tokens.text,
      textSecondary: tokens.textSecondary,
      accent: tokens.accent,
      primary: tokens.primary,
      onPrimary: tokens.onPrimary,
      charts: tokens.charts,
      fontSans: tokens.fontSans,
    }).toEqual({
      bg: "#F9F9FA",
      surface: "#FFFFFF",
      border: "#DCDFE0",
      text: "#2F3C45",
      textSecondary: "#656F76",
      accent: "#509EE3",
      primary: "#3B75A7",
      onPrimary: "#FFFFFF",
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
      fontSans: 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif',
    });
  });

  it("reads: every text color on its ground, every mark on its own", () => {
    expect(tokenProblems(tokens)).toEqual([]);
  });

  it("tints the selected row, a row's hover and a panel's fill within a step of Metabase's own", () => {
    const drift = (derived: string, metabase: string) =>
      Math.abs(lightness(derived) - lightness(metabase)) <= MAX_TINT_DRIFT;
    expect([
      drift(tokens.accentSubtle, METABASE_SELECTED),
      drift(tokens.accentHover, METABASE_HOVER),
      drift(tokens.surfaceSubtle, METABASE_SUBTLE),
    ]).toEqual([true, true, true]);
  });

  it("labels the primary button and its hover by both of check:render's floors", () => {
    const reads = (label: string, fill: string) =>
      contrast(label, fill) >= TEXT_CONTRAST && apcaContrast(label, fill) >= APCA_TEXT_MIN;
    expect([
      reads(tokens.onPrimary, tokens.primary),
      reads(tokens.onPrimary, tokens.primaryHover),
    ]).toEqual([true, true]);
  });

  it("moves the primary button's hover clear of it", () => {
    expect(
      Math.abs(lightness(tokens.primaryHover) - lightness(tokens.primary)),
    ).toBeGreaterThanOrEqual(MIN_HOVER_GAP);
  });
});
