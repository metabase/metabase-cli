import { afterEach, assert, describe, expect, it, vi } from "vitest";

import { ConfigError, NetworkError } from "../errors";

import { HttpError } from "./errors";
import {
  captureFetch,
  jsonResponse,
  TEST_USER_AGENT,
  thrownBy,
  type FetchCapture,
  type FetchScript,
} from "../testing/fetch-capture";
import { redirectingServer } from "../testing/redirecting-server";
import {
  discoverMetadata,
  exchangeCode,
  OAUTH_SCOPE,
  OAUTH_UNSUPPORTED_MESSAGE,
  refreshTokens,
  revokeToken,
  tryDiscoverMetadata,
} from "./oauth";

function installFetch(script: FetchScript): FetchCapture {
  const capture = captureFetch(script);
  vi.stubGlobal("fetch", capture.fetch);
  return capture;
}

const TOKEN_ENDPOINT = "https://mb.example.com/oauth/token";
describe("oauth HTTP boundary", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("discovers authorization server metadata", async () => {
    const stub = installFetch([
      jsonResponse({
        issuer: "https://mb.example.com",
        authorization_endpoint: "https://mb.example.com/oauth/authorize",
        token_endpoint: TOKEN_ENDPOINT,
        registration_endpoint: "https://mb.example.com/oauth/register",
        scopes_supported: ["agent:sql:read", OAUTH_SCOPE],
      }),
    ]);
    const metadata = await discoverMetadata("https://mb.example.com", TEST_USER_AGENT);
    expect(metadata).toEqual({
      issuer: "https://mb.example.com",
      authorization_endpoint: "https://mb.example.com/oauth/authorize",
      token_endpoint: TOKEN_ENDPOINT,
      registration_endpoint: "https://mb.example.com/oauth/register",
      scopes_supported: ["agent:sql:read", OAUTH_SCOPE],
    });
    expect(stub.calls[0]?.url).toBe(
      "https://mb.example.com/.well-known/oauth-authorization-server",
    );
  });

  it("asks for the metadata and the server's properties without the configured URL's query", async () => {
    const stub = installFetch([
      jsonResponse({
        issuer: "https://mb.example.com",
        authorization_endpoint: "https://mb.example.com/oauth/authorize",
        token_endpoint: TOKEN_ENDPOINT,
      }),
      jsonResponse({ version: { tag: "v0.64.0" } }),
    ]);

    await tryDiscoverMetadata("https://mb.example.com/?token=FAKEQTOKEN#frag", TEST_USER_AGENT);

    expect(stub.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/.well-known/oauth-authorization-server",
      "https://mb.example.com/api/session/properties",
    ]);
  });

  it("discovers metadata for an instance hosted under a subpath", async () => {
    const stub = installFetch([
      jsonResponse({
        issuer: "https://my.org.com/metabase",
        authorization_endpoint: "https://my.org.com/metabase/oauth/authorize",
        token_endpoint: "https://my.org.com/metabase/oauth/token",
      }),
    ]);
    const metadata = await discoverMetadata("https://my.org.com/metabase", TEST_USER_AGENT);
    expect(metadata).toEqual({
      issuer: "https://my.org.com/metabase",
      authorization_endpoint: "https://my.org.com/metabase/oauth/authorize",
      token_endpoint: "https://my.org.com/metabase/oauth/token",
    });
    expect(stub.calls[0]?.url).toBe(
      "https://my.org.com/metabase/.well-known/oauth-authorization-server",
    );
  });

  it("treats an agent-API-only OAuth server (no full-access scope advertised) as no OAuth support", async () => {
    installFetch([
      jsonResponse({
        issuer: "https://mb.example.com",
        authorization_endpoint: "https://mb.example.com/oauth/authorize",
        token_endpoint: TOKEN_ENDPOINT,
        scopes_supported: ["agent:sql:read", "agent:query"],
      }),
      jsonResponse({ version: { tag: "v0.62.1" } }),
    ]);
    expect(await tryDiscoverMetadata("https://mb.example.com", TEST_USER_AGENT)).toBeNull();
  });

  it("accepts a discovery document that omits scopes_supported on a version that grants the full-access scope without advertising it", async () => {
    installFetch([
      jsonResponse({
        issuer: "https://mb.example.com",
        authorization_endpoint: "https://mb.example.com/oauth/authorize",
        token_endpoint: TOKEN_ENDPOINT,
      }),
      jsonResponse({ version: { tag: "v0.64.0" } }),
    ]);
    expect(await tryDiscoverMetadata("https://mb.example.com", TEST_USER_AGENT)).toEqual({
      issuer: "https://mb.example.com",
      authorization_endpoint: "https://mb.example.com/oauth/authorize",
      token_endpoint: TOKEN_ENDPOINT,
    });
  });

  it("treats the SPA shell served at the discovery path (pre-v60) as no OAuth support", async () => {
    installFetch([
      new Response("<!DOCTYPE html><html><body>Metabase</body></html>", {
        status: 200,
        headers: { "content-type": "text/html;charset=utf-8" },
      }),
    ]);
    expect(await tryDiscoverMetadata("https://mb.example.com", TEST_USER_AGENT)).toBeNull();
  });

  it("treats a 404 at the discovery path as no OAuth support", async () => {
    installFetch([new Response("Not found.", { status: 404 })]);
    expect(await tryDiscoverMetadata("https://mb.example.com", TEST_USER_AGENT)).toBeNull();
  });

  it("reports a redirect at the discovery path as an HTTP failure, not as no OAuth support", async () => {
    installFetch([
      new Response(null, {
        status: 308,
        headers: { location: "https://new.example.com/.well-known/oauth-authorization-server" },
      }),
    ]);
    const error = await tryDiscoverMetadata("https://mb.example.com", TEST_USER_AGENT).catch(
      (caught: unknown) => caught,
    );
    assert(error instanceof HttpError, "expected HttpError");
    expect(error.kind).toBe("redirect");
    expect(error.message).toBe(
      "Metabase answered GET /.well-known/oauth-authorization-server with a redirect (308) to https://new.example.com, which this client does not follow. If Metabase moved, use its new address.",
    );
  });

  it("discoverMetadata names the required Metabase version when OAuth is unsupported", async () => {
    installFetch([new Response("Not found.", { status: 404 })]);
    const error = await discoverMetadata("https://mb.example.com", TEST_USER_AGENT).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ConfigError);
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(OAUTH_UNSUPPORTED_MESSAGE);
  });

  it("rejects a discovery document whose endpoints point at another origin", async () => {
    installFetch([
      jsonResponse({
        issuer: "https://mb.example.com",
        authorization_endpoint: "https://mb.example.com/oauth/authorize",
        // A tampered document trying to redirect the token exchange (code + PKCE verifier).
        token_endpoint: "https://attacker.example.com/oauth/token",
      }),
    ]);
    const error = await discoverMetadata("https://mb.example.com", TEST_USER_AGENT).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ConfigError);
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toContain("token endpoint");
    expect(error.message).toContain("does not match the Metabase URL");
  });

  it("rejects a non-loopback http endpoint (no cleartext token transport)", async () => {
    installFetch([
      jsonResponse({
        issuer: "http://mb.example.com",
        authorization_endpoint: "http://mb.example.com/oauth/authorize",
        token_endpoint: "http://mb.example.com/oauth/token",
      }),
    ]);
    const error = await discoverMetadata("http://mb.example.com", TEST_USER_AGENT).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ConfigError);
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toContain("must use https");
  });

  it("allows a loopback http instance for local development", async () => {
    installFetch([
      jsonResponse({
        issuer: "http://localhost:3000",
        authorization_endpoint: "http://localhost:3000/oauth/authorize",
        token_endpoint: "http://localhost:3000/oauth/token",
      }),
    ]);
    const metadata = await discoverMetadata("http://localhost:3000", TEST_USER_AGENT);
    expect(metadata).toEqual({
      issuer: "http://localhost:3000",
      authorization_endpoint: "http://localhost:3000/oauth/authorize",
      token_endpoint: "http://localhost:3000/oauth/token",
    });
  });

  it("keeps the tokens of a response that is not valid JSON out of the error", async () => {
    installFetch([
      new Response('{"expires_in":3600,"access_token":secret-access-token}', {
        headers: { "content-type": "application/json" },
      }),
    ]);

    const error = await thrownBy(() =>
      exchangeCode({
        tokenEndpoint: TOKEN_ENDPOINT,
        code: "the-code",
        redirectUri: "http://127.0.0.1:5000/callback",
        clientId: "client-1",
        codeVerifier: "verifier-1",
        userAgent: TEST_USER_AGENT,
      }),
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("OAuth token exchange: invalid JSON response");
  });

  it("exchanges an authorization code for tokens with a form-encoded body", async () => {
    const stub = installFetch([
      jsonResponse({
        access_token: "acc",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: "ref",
        scope: "mb:full",
      }),
    ]);
    const tokens = await exchangeCode({
      tokenEndpoint: TOKEN_ENDPOINT,
      code: "the-code",
      redirectUri: "http://127.0.0.1:5000/callback",
      clientId: "client-1",
      codeVerifier: "verifier-1",
      userAgent: TEST_USER_AGENT,
    });
    expect(tokens).toEqual({
      access_token: "acc",
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: "ref",
      scope: "mb:full",
    });
    const call = stub.calls[0];
    expect(call?.method).toBe("POST");
    expect(call?.body).toBe(
      new URLSearchParams({
        grant_type: "authorization_code",
        code: "the-code",
        redirect_uri: "http://127.0.0.1:5000/callback",
        client_id: "client-1",
        code_verifier: "verifier-1",
      }).toString(),
    );
  });

  it("refreshes tokens with grant_type=refresh_token", async () => {
    const stub = installFetch([
      jsonResponse({ access_token: "acc2", token_type: "Bearer", refresh_token: "ref2" }),
    ]);
    const tokens = await refreshTokens({
      tokenEndpoint: TOKEN_ENDPOINT,
      refreshToken: "ref1",
      clientId: "client-1",
      userAgent: TEST_USER_AGENT,
    });
    expect(tokens).toEqual({ access_token: "acc2", token_type: "Bearer", refresh_token: "ref2" });
    expect(stub.calls[0]?.body).toBe(
      new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: "ref1",
        client_id: "client-1",
      }).toString(),
    );
  });

  it("surfaces the OAuth error_description on a non-2xx token response", async () => {
    installFetch([
      jsonResponse({ error: "invalid_grant", error_description: "code is expired" }, 400),
    ]);
    const error = await refreshTokens({
      tokenEndpoint: TOKEN_ENDPOINT,
      refreshToken: "ref1",
      clientId: "client-1",
      userAgent: TEST_USER_AGENT,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConfigError);
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("OAuth token refresh failed (400): code is expired");
  });

  it("classifies a 5xx token response as a retryable HttpError, not a terminal ConfigError", async () => {
    installFetch([jsonResponse({ error: "temporarily_unavailable" }, 503)]);
    const error = await refreshTokens({
      tokenEndpoint: TOKEN_ENDPOINT,
      refreshToken: "ref1",
      clientId: "client-1",
      userAgent: TEST_USER_AGENT,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HttpError);
    assert(error instanceof HttpError, "expected HttpError");
    expect(error.status).toBe(503);
    expect(error.isRetryable).toBe(true);
  });

  it("masks the code and the verifier in a 503 answer to the exchange that quotes them", async () => {
    installFetch([
      jsonResponse(
        { error: "temporarily_unavailable", error_description: "code-123 with verifier-456" },
        503,
      ),
    ]);

    const error = await thrownBy(() =>
      exchangeCode({
        tokenEndpoint: TOKEN_ENDPOINT,
        code: "code-123",
        redirectUri: "http://127.0.0.1:5000/callback",
        clientId: "client-1",
        codeVerifier: "verifier-456",
        userAgent: TEST_USER_AGENT,
      }),
    );

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.developerDetail.body).toBe(
      '{"error":"temporarily_unavailable","error_description":"[REDACTED] with [REDACTED]"}',
    );
  });

  it("reads the error_description of a 400 whose keys spell the refresh token", async () => {
    installFetch([
      jsonResponse({ error: "invalid_grant", error_description: "unknown token error" }, 400),
    ]);

    const error = await thrownBy(() =>
      refreshTokens({
        tokenEndpoint: TOKEN_ENDPOINT,
        refreshToken: "error",
        clientId: "client-1",
        userAgent: TEST_USER_AGENT,
      }),
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("OAuth token refresh failed (400): unknown token [REDACTED]");
  });

  it("masks the revoked token in a 503 answer that quotes it", async () => {
    installFetch([
      new Response("could not revoke ref1-live-token", {
        status: 503,
        headers: { "content-type": "text/plain" },
      }),
    ]);

    const error = await thrownBy(() =>
      revokeToken({
        revocationEndpoint: "https://mb.example.com/oauth/revoke",
        token: "ref1-live-token",
        clientId: "client-1",
        userAgent: TEST_USER_AGENT,
      }),
    );

    assert(error instanceof HttpError, "expected HttpError");
    expect([error.message, error.developerDetail.body]).toEqual([
      "could not revoke [REDACTED]",
      "could not revoke [REDACTED]",
    ]);
  });

  it("maps a transport failure to a host-aware NetworkError, not a bare fetch error", async () => {
    const cause = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:443"), {
      code: "ECONNREFUSED",
    });
    const transportFailure = Object.assign(new TypeError("fetch failed"), { cause });
    installFetch([transportFailure]);
    const error = await refreshTokens({
      tokenEndpoint: TOKEN_ENDPOINT,
      refreshToken: "ref1",
      clientId: "client-1",
      userAgent: TEST_USER_AGENT,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(NetworkError);
    assert(error instanceof NetworkError, "expected NetworkError");
    expect(error.message).toBe(
      "Could not reach Metabase: Connection refused by mb.example.com — is Metabase running and is the port correct?",
    );
  });

  it("stamps the caller's user-agent on OAuth requests", async () => {
    const stub = installFetch([
      jsonResponse({ access_token: "acc", token_type: "Bearer", refresh_token: "ref" }),
    ]);
    await refreshTokens({
      tokenEndpoint: TOKEN_ENDPOINT,
      refreshToken: "ref1",
      clientId: "client-1",
      userAgent: TEST_USER_AGENT,
    });
    expect(stub.calls[0]?.headers["user-agent"]).toBe(TEST_USER_AGENT);
  });

  it("revokes a token with the token and client_id in the form body", async () => {
    const stub = installFetch([new Response("", { status: 200 })]);
    await revokeToken({
      revocationEndpoint: "https://mb.example.com/oauth/revoke",
      token: "ref1",
      clientId: "client-1",
      userAgent: TEST_USER_AGENT,
    });
    expect(stub.calls[0]?.body).toBe(
      new URLSearchParams({ token: "ref1", client_id: "client-1" }).toString(),
    );
  });
});

describe("oauth redirects", () => {
  it("follows no redirect from the token endpoint, and reports it as an HTTP failure", async () => {
    const servers = await redirectingServer();
    try {
      const refresh = refreshTokens({
        tokenEndpoint: `${servers.url}/oauth/token`,
        userAgent: TEST_USER_AGENT,
        refreshToken: "refresh-token",
        clientId: "client",
      });

      const error = await refresh.then(
        () => null,
        (reason: unknown) => reason,
      );
      assert(error instanceof HttpError);
      expect(error.kind).toBe("redirect");
      expect(error.message).toBe(
        `Metabase answered POST /oauth/token with a redirect (307) to ${servers.target}, which this client does not follow. If Metabase moved, use its new address.`,
      );
      expect(servers.targetRequests()).toBe(0);
    } finally {
      await servers.close();
    }
  });
});
