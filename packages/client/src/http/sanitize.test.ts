import { describe, expect, it } from "vitest";

import { redactBody, redactHeaders, type RedactionContext } from "./sanitize";

describe("redactHeaders", () => {
  it("redacts all sensitive header names case-insensitively", () => {
    expect(
      redactHeaders({
        Authorization: "Bearer abc",
        "X-API-Key": "mb_secret_key_123",
        "x-metabase-session": "session-id",
        Cookie: "session=foo",
        "Set-Cookie": "session=foo",
        "Proxy-Authorization": "Basic abc",
        "X-Custom": "kept",
      }),
    ).toEqual({
      Authorization: "[REDACTED]",
      "X-API-Key": "[REDACTED]",
      "x-metabase-session": "[REDACTED]",
      Cookie: "[REDACTED]",
      "Set-Cookie": "[REDACTED]",
      "Proxy-Authorization": "[REDACTED]",
      "X-Custom": "kept",
    });
  });

  it("accepts a Headers instance and returns plain entries with sensitive values redacted", () => {
    const headers = new Headers();
    headers.set("authorization", "Bearer abc");
    headers.set("content-type", "application/json");
    expect(redactHeaders(headers)).toEqual({
      authorization: "[REDACTED]",
      "content-type": "application/json",
    });
  });
});

describe("redactBody", () => {
  it("replaces every occurrence of each known secret with [REDACTED]", () => {
    const apiKey = "literal_secret_value";
    const ctx: RedactionContext = { knownSecrets: new Set([apiKey]) };
    expect(redactBody(`leaked: ${apiKey} and again ${apiKey}`, ctx)).toBe(
      "leaked: [REDACTED] and again [REDACTED]",
    );
  });

  it("returns the body unchanged when no known secret appears in it", () => {
    const ctx: RedactionContext = { knownSecrets: new Set(["nope"]) };
    expect(redactBody('{"message":"not authenticated"}', ctx)).toBe(
      '{"message":"not authenticated"}',
    );
  });

  it("ignores empty strings in knownSecrets to avoid replacing every position", () => {
    const ctx: RedactionContext = { knownSecrets: new Set(["", "real"]) };
    expect(redactBody("real value here", ctx)).toBe("[REDACTED] value here");
  });
});

describe("redactBody, a JSON body", () => {
  it("masks a secret in the string values and leaves the object keys as written", () => {
    expect(
      redactBody('{"errors": {"password": "did not match stored password"}}', {
        knownSecrets: new Set(["password"]),
      }),
    ).toBe('{"errors": {"password": "did not match stored [REDACTED]"}}');
  });

  it("masks a secret in every form a string value echoes it", () => {
    const body = String.raw`{"p\"w/d x":["p\"w/d x","\u0070\"w/d x","p\"w\/d x","p%22w%2Fd%20x","p\"w/d+x"]}`;

    expect(redactBody(body, { knownSecrets: new Set(['p"w/d x']) })).toBe(
      String.raw`{"p\"w/d x":["[REDACTED]","[REDACTED]","[REDACTED]","[REDACTED]","[REDACTED]"]}`,
    );
  });

  it("masks a body that does not parse as JSON throughout", () => {
    expect(
      redactBody('{"password": "did not match stored password"', {
        knownSecrets: new Set(["password"]),
      }),
    ).toBe('{"[REDACTED]": "did not match stored [REDACTED]"');
  });
});

describe("redactBody, a secret echoed more than once", () => {
  it("redacts the echo as written where an encoded echo overlaps it", () => {
    expect(redactBody("1x%61xa", { knownSecrets: new Set(["1xa"]) })).toBe("1x%6[REDACTED]");
  });
});

describe("redactBody, a secret holding the start of an escape", () => {
  const backslashes = "\\".repeat(32);

  it("answers at once for a secret of backslashes the body does not hold", () => {
    const body = `x${"\\".repeat(63)}y`;

    expect(redactBody(body, { knownSecrets: new Set([`${backslashes}z`]) })).toBe(body);
  });

  it("redacts a secret of backslashes that a JSON body escapes", () => {
    expect(
      redactBody(JSON.stringify({ message: backslashes }), {
        knownSecrets: new Set([backslashes]),
      }),
    ).toBe('{"message":"[REDACTED]"}');
  });
});
