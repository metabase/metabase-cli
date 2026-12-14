import { describe, expect, it } from "vitest";

import { tokens } from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import {
  changeTone,
  identityColor,
  toneFor,
} from "../../packages/cli/skill-data/data-app/template/src/kit/tones";

const HEALTH = { ok: 75, bad: 60, higherIsBetter: true };
const DAYS_OVERDUE = { ok: 0, bad: 30, higherIsBetter: false };

describe("toneFor", () => {
  it("tones a score where higher is better", () => {
    expect([58, 60, 71, 75, 84].map((value) => toneFor(value, HEALTH))).toEqual([
      "negative",
      "warning",
      "warning",
      "positive",
      "positive",
    ]);
  });

  it("tones a measure where lower is better", () => {
    expect([0, 12, 30, 45].map((value) => toneFor(value, DAYS_OVERDUE))).toEqual([
      "positive",
      "warning",
      "warning",
      "negative",
    ]);
  });

  it("is neutral for a missing value", () => {
    expect([toneFor(null, HEALTH), toneFor(Number.NaN, HEALTH)]).toEqual(["neutral", "neutral"]);
  });

  it("refuses thresholds in the wrong order for the direction", () => {
    expect(() => toneFor(70, { ok: 60, bad: 75, higherIsBetter: true })).toThrow(
      "toneFor: ok (60) is on the bad side of bad (75)",
    );
  });
});

describe("changeTone", () => {
  it("colors a change by the direction the measure improves", () => {
    expect([changeTone(4), changeTone(-4), changeTone(4, false), changeTone(-4, false)]).toEqual([
      "positive",
      "negative",
      "negative",
      "positive",
    ]);
  });

  it("is neutral for no change or a missing one", () => {
    expect([changeTone(0), changeTone(undefined)]).toEqual(["neutral", "neutral"]);
  });
});

describe("identityColor", () => {
  it("gives a name the same identity hue every time, ignoring case and spacing", () => {
    const color = identityColor("Fernhill Trading");
    expect(tokens.identity).toContain(color);
    expect([identityColor("Fernhill Trading"), identityColor(" fernhill trading ")]).toEqual([
      color,
      color,
    ]);
  });

  it("spreads names across the hues", () => {
    const names = ["Fernhill Trading", "Harbor Labs", "Meridian Bank", "Orbital Freight"];
    expect(new Set(names.map(identityColor)).size).toBeGreaterThan(2);
  });
});
