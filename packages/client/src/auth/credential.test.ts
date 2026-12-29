import { describe, expect, it } from "vitest";

import { ConfigError } from "../errors";
import {
  type ApiKeyCredential,
  type OAuthCredential,
  assertCredentialHeaderSafe,
  credentialAuthHeader,
  credentialSecrets,
  expiresAtFromNow,
  isOAuthExpired,
} from "./credential";

const API_KEY: ApiKeyCredential = { kind: "apiKey", apiKey: "mb_secret" };

function oauth(overrides: Partial<OAuthCredential> = {}): OAuthCredential {
  return {
    kind: "oauth",
    accessToken: "access-tok",
    refreshToken: "refresh-tok",
    expiresAt: "2026-01-01T00:00:00.000Z",
    clientId: "client-123",
    ...overrides,
  };
}

function isRefused(apiKey: string): boolean {
  try {
    assertCredentialHeaderSafe({ kind: "apiKey", apiKey });
    return false;
  } catch (error) {
    if (error instanceof ConfigError) {
      return true;
    }
    throw error;
  }
}

describe("credentialAuthHeader", () => {
  it("uses the x-api-key header for an API key credential", () => {
    expect(credentialAuthHeader(API_KEY)).toEqual({ name: "x-api-key", value: "mb_secret" });
  });

  it("uses an Authorization Bearer header for an OAuth credential", () => {
    expect(credentialAuthHeader(oauth())).toEqual({
      name: "authorization",
      value: "Bearer access-tok",
    });
  });
});

describe("assertCredentialHeaderSafe", () => {
  it("refuses, inside a key, each Latin-1 character Node's fetch refuses in a header, and no other", () => {
    const refused = Array.from({ length: 0x100 }, (_, codeUnit) => codeUnit).filter((codeUnit) =>
      isRefused(`mb_FAKE${String.fromCharCode(codeUnit)}key`),
    );

    expect(refused).toEqual([
      0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f,
      0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e,
      0x1f, 0x7f,
    ]);
  });
});

describe("credentialSecrets", () => {
  it("returns the API key as the only secret", () => {
    expect(credentialSecrets(API_KEY)).toEqual(["mb_secret"]);
  });

  it("returns both OAuth tokens as secrets to redact", () => {
    expect(credentialSecrets(oauth())).toEqual(["access-tok", "refresh-tok"]);
  });
});

describe("isOAuthExpired", () => {
  const expiresAt = "2026-06-08T12:00:00.000Z";
  const expiryMs = Date.parse(expiresAt);

  it("is not expired well before the expiry", () => {
    expect(isOAuthExpired(oauth({ expiresAt }), expiryMs - 5 * 60_000)).toBe(false);
  });

  it("treats the token as expired within the 60s skew window", () => {
    expect(isOAuthExpired(oauth({ expiresAt }), expiryMs - 30_000)).toBe(true);
  });

  it("is expired at and after the expiry", () => {
    expect(isOAuthExpired(oauth({ expiresAt }), expiryMs)).toBe(true);
    expect(isOAuthExpired(oauth({ expiresAt }), expiryMs + 60_000)).toBe(true);
  });

  it("treats an unparseable expiry as expired (fail safe, never fail open)", () => {
    expect(isOAuthExpired(oauth({ expiresAt: "not-a-date" }), expiryMs)).toBe(true);
    expect(isOAuthExpired(oauth({ expiresAt: "" }), expiryMs)).toBe(true);
  });
});

describe("expiresAtFromNow", () => {
  it("adds the lifetime in seconds to now and renders an ISO timestamp", () => {
    const now = Date.parse("2026-06-08T12:00:00.000Z");
    expect(expiresAtFromNow(3600, now)).toBe("2026-06-08T13:00:00.000Z");
  });
});
