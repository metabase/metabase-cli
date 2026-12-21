import { assert, describe, expect, it } from "vitest";
import { z } from "zod";

import { ValidationError } from "../errors";
import { createTransport } from "../http/transport";
import { captureFetch, TEST_USER_AGENT, thrownBy } from "../testing/fetch-capture";
import { fetchOptionalParsed } from "./optional-parsed";

// The answer as fetch hands it over, carrying the URL it was fetched from.
function answeredFrom(url: string, body: string): Response {
  const response = new Response(body, {
    status: 200,
    headers: { "content-type": "application/json" },
  });
  Object.defineProperty(response, "url", { value: url });
  return response;
}

describe("fetchOptionalParsed", () => {
  it("masks a secret query parameter in the source of a value that does not match", async () => {
    const sent = "https://m.example.com/api/setting/x?token=abc";
    const fakeFetch = captureFetch([answeredFrom(sent, '"not a number"')]);
    const transport = createTransport(
      { url: "https://m.example.com", credential: { kind: "apiKey", apiKey: "k" } },
      { userAgent: TEST_USER_AGENT, fetchImpl: fakeFetch.fetch },
    );

    const error = await thrownBy(() =>
      fetchOptionalParsed(transport, "/api/setting/x", z.number(), { query: { token: "abc" } }),
    );

    assert(error instanceof ValidationError, "expected ValidationError");
    expect([error.message, error.developerDetail.source]).toEqual([
      "https://m.example.com/api/setting/x?token=[REDACTED]: value did not match expected schema",
      "https://m.example.com/api/setting/x?token=[REDACTED]",
    ]);
  });
});
