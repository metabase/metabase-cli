import { describe, expect, it } from "vitest";

import { redactError, redactorFor } from "./redact";
import { StageError } from "./stage";

const URL = "postgres://wh:canary@h/db";

describe("redactorFor", () => {
  it("masks a secret that holds another whole, and ignores an empty one", () => {
    const redact = redactorFor(["canary", "", URL]);

    expect(redact(`could not open ${URL}; password canary`)).toBe(
      "could not open <redacted>; password <redacted>",
    );
  });
});

describe("redactError", () => {
  it("keeps the stage, masks the message and drops the cause", () => {
    const error = new StageError("setup", `could not connect Warehouse: ${URL}`, {
      cause: new Error(URL),
    });

    const redacted = redactError(error, redactorFor([URL]));

    expect(redacted).toBeInstanceOf(StageError);
    expect({
      stage: redacted instanceof StageError ? redacted.stage : null,
      message: redacted.message,
      cause: redacted.cause,
    }).toEqual({
      stage: "setup",
      message: "could not connect Warehouse: <redacted>",
      cause: undefined,
    });
  });

  it("answers a plain error for an unclassified failure", () => {
    const redacted = redactError(new TypeError(`bad ${URL}`), redactorFor([URL]));

    expect([redacted instanceof StageError, redacted.message]).toEqual([false, "bad <redacted>"]);
  });
});
