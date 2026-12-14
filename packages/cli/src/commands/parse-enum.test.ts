import { describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { choiceArg } from "../runtime/citty";
import { parseEnumFlag } from "./parse-enum";

const filterFlag = choiceArg({ type: "string", description: "Filter preset", default: "all" }, [
  "all",
  "mine",
  "archived",
]);

describe("parseEnumFlag", () => {
  it("returns the narrowed value for one of the flag's choices", () => {
    expect(parseEnumFlag("mine", filterFlag, "filter")).toBe("mine");
  });

  it("throws ConfigError listing the flag's choices for any other value", () => {
    expect(() => parseEnumFlag("bogus", filterFlag, "filter")).toThrow(
      new ConfigError('invalid filter: "bogus" (expected one of: all, mine, archived)'),
    );
  });

  it("uses the supplied name in the message", () => {
    expect(() => parseEnumFlag("", filterFlag, "preset")).toThrow(
      new ConfigError('invalid preset: "" (expected one of: all, mine, archived)'),
    );
  });
});
