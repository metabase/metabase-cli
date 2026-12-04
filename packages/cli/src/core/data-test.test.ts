import { describe, expect, it } from "vitest";

import { testRefText } from "./data-test";

describe("testRefText", () => {
  it("writes a test as its kind and id", () => {
    expect(testRefText({ type: "action", id: 9 })).toBe("action-test:9");
  });
});
