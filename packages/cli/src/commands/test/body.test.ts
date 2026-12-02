import { describe, expect, it } from "vitest";

import { DATA_TEST_TYPES } from "@metabase/client/domain/data-test";
import { ConfigError } from "@metabase/client/errors";

import { refuseForeignFields } from "./body";

function refusal(run: () => void): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return null;
}

describe("refuseForeignFields", () => {
  it.each(DATA_TEST_TYPES)("leaves `now` on a %s test to the server's capability", (type) => {
    expect(
      refusal(() => refuseForeignFields({ type, id: 3 }, { now: "2026-10-13T00:00:00Z" })),
    ).toBeNull();
  });

  it.each(["transform", "card", "segment", "measure"] as const)(
    "refuses `parameters` on a %s test, which calls no action",
    (type) => {
      const error = refusal(() => refuseForeignFields({ type, id: 3 }, { parameters: {} }));

      expect(error).toBeInstanceOf(ConfigError);
      expect(error).toHaveProperty("message", `a ${type} test takes no parameters`);
    },
  );
});
