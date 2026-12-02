import { describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { runScope } from "./run-scope";

describe("runScope", () => {
  it("reads --id as the runs of one test", () => {
    expect(runScope("card-test:34", undefined)).toEqual({ type: "card", testId: 34 });
  });

  it("reads --type as the runs of every test of the type", () => {
    expect(runScope(undefined, "segment")).toEqual({ type: "segment", testId: undefined });
  });

  it("accepts --type beside an --id of the same type, as mb test list does", () => {
    expect(runScope("card-test:34", "card")).toEqual({ type: "card", testId: 34 });
  });

  it("refuses an --id of another type than --type", () => {
    expect(() => runScope("card-test:34", "segment")).toThrow(
      new ConfigError("--id card-test:34 is not of type segment; drop --type or --id"),
    );
  });

  it("refuses a call that names neither", () => {
    expect(() => runScope(undefined, undefined)).toThrow(
      new ConfigError("pass --id for the runs of one test, or --type for those of a test type"),
    );
  });

  it("refuses the entity under test where the test belongs", () => {
    expect(() => runScope("card:12", undefined)).toThrow(
      new ConfigError(
        'invalid --id: "card:12" names an entity; this command takes a test, <type>-test:<id>, such as card-test:34',
      ),
    );
  });

  it("refuses a type no test covers", () => {
    expect(() => runScope(undefined, "dashboard")).toThrow(
      new ConfigError(
        'invalid --type: "dashboard" (expected one of: transform, card, segment, measure, action)',
      ),
    );
  });
});
