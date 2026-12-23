import { describe, expect, it } from "vitest";

import { TimeoutError } from "@metabase/client/errors";

import { waitFor } from "./wait-for";

const POLL = { intervalMs: 1, timeoutMs: 20 };

describe("waitFor", () => {
  it("names what it waited for when the poll times out", async () => {
    const wait = waitFor(
      "the answer",
      async () => 1,
      () => false,
      POLL,
    );

    await expect(wait).rejects.toBeInstanceOf(TimeoutError);
    await expect(wait).rejects.toThrow("Polling timed out after 20ms waiting for the answer");
  });

  it("rethrows a request timeout from fn unchanged", async () => {
    const requestTimeout = new TimeoutError("Request timed out after 5ms", {
      kind: "http",
      method: "GET",
      url: "http://localhost/api/task/info",
      timeoutMs: 5,
    });

    const wait = waitFor(
      "the answer",
      async () => {
        throw requestTimeout;
      },
      () => false,
      POLL,
    );

    await expect(wait).rejects.toBe(requestTimeout);
  });
});
