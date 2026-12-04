import { describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { parseId } from "./parse-id";

describe("parseId", () => {
  it("refuses an id past the precision a number carries", () => {
    expect(() => parseId("99999999999999999999", "run id")).toThrow(
      new ConfigError(`invalid run id: "99999999999999999999" (larger than 9007199254740991)`),
    );
  });

  it("reads the largest id a number carries exactly", () => {
    expect(parseId("9007199254740991")).toBe(Number.MAX_SAFE_INTEGER);
  });
});
