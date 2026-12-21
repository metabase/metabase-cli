import { describe, expect, it } from "vitest";

import {
  bodySecrets,
  isSecretKey,
  redactBody,
  redactHeaders,
  type RedactionContext,
} from "./sanitize";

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

  it("leaves a string value that holds no secret as written, escapes and all", () => {
    const body = String.raw`{"message":"caf\u00e9 at \/x","password":"hunter2"}`;

    expect(redactBody(body, { knownSecrets: new Set(["hunter2"]) })).toBe(
      String.raw`{"message":"caf\u00e9 at \/x","password":"[REDACTED]"}`,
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

// The server quotes a refused value inside its message, and the body escapes the message again.
describe("redactBody, a secret quoted inside a string value", () => {
  it("masks a secret holding a quote", () => {
    const body = String.raw`{"errors":{"password":"valid password that is not too common, received: \"correct\\\"horse\""}}`;

    expect(redactBody(body, { knownSecrets: new Set(['correct"horse']) })).toBe(
      String.raw`{"errors":{"password":"valid password that is not too common, received: \"[REDACTED]\""}}`,
    );
  });

  it("masks a secret holding a backslash", () => {
    const body = String.raw`{"errors":{"password":"valid password that is not too common, received: \"back\\\\slash\""}}`;

    expect(redactBody(body, { knownSecrets: new Set([String.raw`back\slash`]) })).toBe(
      String.raw`{"errors":{"password":"valid password that is not too common, received: \"[REDACTED]\""}}`,
    );
  });
});

describe("redactBody, a secret echoed more than once", () => {
  it("redacts the echo as written where an encoded echo overlaps it", () => {
    expect(redactBody("1x%61xa", { knownSecrets: new Set(["1xa"]) })).toBe("1x%6[REDACTED]");
  });
});

describe("redactBody, a secret that holds another", () => {
  const uri = "mongodb://alice:hunter2@db.internal:27017/sales";

  it.each([
    ["the longer added first", [uri, "hunter2"]],
    ["the shorter added first", ["hunter2", uri]],
  ])("masks the longer whole, %s", (_order, secrets) => {
    expect(
      redactBody(`{"message":"could not open ${uri}"}`, { knownSecrets: new Set(secrets) }),
    ).toBe('{"message":"could not open [REDACTED]"}');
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

// Every database connection field a live Metabase's engines hold a credential in.
const CONNECTION_SECRET_KEYS = [
  "token",
  "oauth-secret",
  "wif-token",
  "tunnel-pass",
  "tunnel-private-key",
  "tunnel-private-key-passphrase",
  "auth-password-value",
  "password",
  "ssl-key-password-value",
  "conn-uri",
  "pass",
  "ssl-keystore-password-value",
  "ssl-truststore-password-value",
  "oauth-client-secret",
  "private-key-passphrase",
  "secret_key",
  "ad-client-secret",
  "ad-client-certificate-password-value",
  "ad-client-key-password-value",
  "ssl-key-value",
  "client-ssl-key-value",
  "ssl-keystore-value",
  "service-account-json",
  "private-key-value",
  "ad-client-key-value",
];

// Connection fields whose values are words such as `local` or `uploaded`, or paths, which masking
// would scrub from every error.
const CONNECTION_PLAIN_KEYS = [
  "auth-mode",
  "wif-token-file-path",
  "tunnel-auth-option",
  "json-unfolding",
  "auth-enabled",
  "auth-username",
  "auth-provider",
  "oauth-token-url",
  "oauth-token-headers",
  "ssl-use-client-auth",
  "ssl-key-options",
  "ssl-key-path",
  "authdb",
  "client-ssl-key-options",
  "client-ssl-key-path",
  "ssl-keystore-options",
  "ssl-keystore-path",
  "oauth-client-id",
  "oauth-token-request-url",
  "oauth-scope",
  "private-key-options",
  "private-key-path",
  "kerberos-credential-cache-path",
  "kerberos-keytab-path",
  "token-info",
  "ad-client-key-options",
  "ad-client-key-path",
  "key",
  "value",
];

describe("isSecretKey", () => {
  it.each(CONNECTION_SECRET_KEYS)("takes the connection field %s for a credential", (name) => {
    expect(isSecretKey(name)).toBe(true);
  });

  it.each(CONNECTION_PLAIN_KEYS)("takes the connection field %s for no credential", (name) => {
    expect(isSecretKey(name)).toBe(false);
  });

  it.each([
    "premium-embedding-token",
    "email-smtp-password",
    "email-smtp-password-override",
    "jwt-shared-secret",
    "embedding-secret-key",
    "openai-api-key",
  ])("takes the setting %s for a credential", (name) => {
    expect(isSecretKey(name)).toBe(true);
  });

  it.each(["email-smtp-username-override", "email-smtp-host-override"])(
    "takes the setting %s for no credential",
    (name) => {
      expect(isSecretKey(name)).toBe(false);
    },
  );

  it.each(["Password", "API_KEY", "X-Api-Key"])("judges %s whatever its case", (name) => {
    expect(isSecretKey(name)).toBe(true);
  });
});

describe("bodySecrets", () => {
  it("takes the strings under secret-looking keys at any depth and nothing beside them", () => {
    expect(
      bodySecrets({
        name: "Warehouse",
        engine: "postgres",
        details: {
          host: "db.example.com",
          port: 5432,
          password: "pg-password",
          "ssl-use-keystore": true,
          "ssl-keystore-value": "keystore-content",
          "ssl-keystore-options": "uploaded",
          tunnel: { "tunnel-private-key": "private-key-content" },
        },
      }),
    ).toEqual(["pg-password", "keystore-content", "private-key-content"]);
  });

  it("takes them from every item of an array", () => {
    expect(
      bodySecrets([{ password: "first-password" }, [{ "remote-sync-token": "second-token" }]]),
    ).toEqual(["first-password", "second-token"]);
  });

  it("passes over an object under a secret-looking key, as a template tag its author named", () => {
    expect(
      bodySecrets({
        "template-tags": { token: { type: "text", name: "token", default: "abc" } },
      }),
    ).toEqual([]);
  });

  it.each([[""], [42], [true], [null]])("takes no %j under a secret-looking key", (value) => {
    expect(bodySecrets({ password: value })).toEqual([]);
  });
});
