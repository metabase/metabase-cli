import { describe, expect, it } from "vitest";

import { tokens } from "./tokens";

const TEXT_CONTRAST = 4.5;
const NON_TEXT_CONTRAST = 3;
// CIE L* points between the page and its wells: below this they read as one tint.
const MIN_LAYER_GAP = 4;

function channels(hex: string): number[] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) {
    throw new Error(`Write ${hex} as #RRGGBB`);
  }
  return match.slice(1).map((pair) => {
    const value = Number.parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
}

function luminance(hex: string): number {
  const [red, green, blue] = channels(hex);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string): number {
  const [first, second] = [luminance(foreground), luminance(background)];
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function lightness(hex: string): number {
  const y = luminance(hex);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
}

type TokenName = {
  [K in keyof typeof tokens]: (typeof tokens)[K] extends string ? K : never;
}[keyof typeof tokens];

// Every text color the components draw, on every ground it sits on.
const TEXT_PAIRS: [TokenName, TokenName][] = [
  ["text", "bg"],
  ["text", "surface"],
  ["text", "surfaceSubtle"],
  ["textSecondary", "surface"],
  ["textSecondary", "surfaceSubtle"],
  ["textSecondary", "border"],
  ["onShell", "shell"],
  ["onShellMuted", "shell"],
  ["onPrimary", "primary"],
  ["onAccent", "accent"],
  ["accent", "surface"],
  ["accent", "surfaceSubtle"],
  ["accent", "accentSubtle"],
  ["positive", "positiveSubtle"],
  ["positive", "surface"],
  ["positive", "surfaceSubtle"],
  ["warning", "warningSubtle"],
  ["warning", "surface"],
  ["warning", "surfaceSubtle"],
  ["negative", "negativeSubtle"],
  ["negative", "surface"],
  ["negative", "surfaceSubtle"],
];

describe("token contrast", () => {
  it.each(TEXT_PAIRS)("%s reads on %s", (foreground, background) => {
    expect(contrast(tokens[foreground], tokens[background])).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it.each(tokens.identity)("white initials read on the identity hue %s", (hue) => {
    expect(contrast(tokens.onPrimary, hue)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  it("input outlines and the focus ring stand out from the surface", () => {
    expect(
      Math.min(
        contrast(tokens.borderStrong, tokens.surface),
        contrast(tokens.accent, tokens.surface),
      ),
    ).toBeGreaterThanOrEqual(NON_TEXT_CONTRAST);
  });

  it("starts the chart series with the accent", () => {
    expect(tokens.charts[0]).toBe(tokens.accent);
  });
});

it("keeps the page and its wells two layers apart", () => {
  expect(Math.abs(lightness(tokens.bg) - lightness(tokens.surfaceSubtle))).toBeGreaterThanOrEqual(
    MIN_LAYER_GAP,
  );
});
