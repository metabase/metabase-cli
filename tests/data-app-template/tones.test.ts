import { describe, expect, it } from "vitest";

import { changeTone } from "../../packages/cli/skill-data/data-app/template/src/kit/tones";

describe("changeTone", () => {
  it("colors a change by the direction the measure improves, and no change or a missing one neutral", () => {
    expect([
      changeTone(4),
      changeTone(-4),
      changeTone(4, false),
      changeTone(-4, false),
      changeTone(0),
      changeTone(undefined),
    ]).toEqual(["positive", "negative", "negative", "positive", "neutral", "neutral"]);
  });
});
