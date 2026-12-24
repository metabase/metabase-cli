import { setImmediate as flushPending } from "node:timers/promises";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApiKeyCredential } from "@metabase/client/auth/credential";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

import { USER_AGENT } from "../user-agent";
import { verifyAndProbe } from "./verify";

const CREDENTIAL: ApiKeyCredential = { kind: "apiKey", apiKey: "mb_verify-key" };
const BASE_URL = "https://m.example.com";

const CURRENT_USER = {
  id: 1,
  email: "admin@example.com",
  common_name: "Admin",
  is_superuser: true,
};
const SESSION_PROPERTIES = { version: { tag: "v0.58.0" }, "token-features": { transforms: true } };

const READ_HEADERS = {
  accept: "application/json",
  "user-agent": USER_AGENT,
  "x-api-key": "mb_verify-key",
};

describe("verifyAndProbe", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("names the CLI and its version on every request it issues", async () => {
    const capture = captureFetch([jsonResponse(CURRENT_USER), jsonResponse(SESSION_PROPERTIES)]);
    vi.stubGlobal("fetch", capture.fetch);

    await verifyAndProbe(BASE_URL, CREDENTIAL);

    expect(capture.calls.map((call) => call.headers["user-agent"])).toEqual([
      USER_AGENT,
      USER_AGENT,
    ]);
  });

  // The transport's single-flight refresh exists so two concurrent 401s share one token refresh.
  // Serialising the two reads would leave it unexercised, so neither response is answered until
  // both requests have been observed on the wire.
  it("holds the user read and the version probe in flight together", async () => {
    let answer: (() => void) | undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const held = (body: unknown) => async (): Promise<Response> => {
      await answered;
      return jsonResponse(body);
    };
    const capture = captureFetch([held(CURRENT_USER), held(SESSION_PROPERTIES)]);
    vi.stubGlobal("fetch", capture.fetch);

    const pending = verifyAndProbe(BASE_URL, CREDENTIAL);
    try {
      await flushPending();
      expect(capture.calls).toEqual([
        {
          url: `${BASE_URL}/api/user/current`,
          method: "GET",
          headers: READ_HEADERS,
          body: null,
        },
        {
          url: `${BASE_URL}/api/session/properties`,
          method: "GET",
          headers: READ_HEADERS,
          body: null,
        },
      ]);
    } finally {
      answer?.();
    }

    expect(await pending).toEqual({
      ok: true,
      user: { id: 1, name: "Admin", isAdmin: true },
      server: {
        version: { kind: "release", tag: "v0.58.0", major: 58, patch: 0 },
        edition: "oss",
        date: null,
        hash: null,
        tokenFeatures: { transforms: true },
      },
    });
  });

  // A transport failure names no route, and a login that reports only "verification failed
  // (current user)" leaves a user unable to tell a blocked route from an unreachable host.
  it("reads a 401 on the user as a credential problem", async () => {
    // The user read reaches fetch first.
    const capture = captureFetch([
      jsonResponse({ message: "Unauthenticated" }, 401),
      jsonResponse(SESSION_PROPERTIES),
    ]);
    vi.stubGlobal("fetch", capture.fetch);

    expect(await verifyAndProbe(BASE_URL, CREDENTIAL)).toMatchObject({
      ok: false,
      which: "user",
      kind: "auth",
      status: 401,
    });
  });

  it("reads a 403 on the user as a server problem, since Metabase serves every identified user", async () => {
    // The user read reaches fetch first.
    const capture = captureFetch([
      jsonResponse({ message: "Forbidden" }, 403),
      jsonResponse(SESSION_PROPERTIES),
    ]);
    vi.stubGlobal("fetch", capture.fetch);

    expect(await verifyAndProbe(BASE_URL, CREDENTIAL)).toMatchObject({
      ok: false,
      which: "user",
      kind: "server",
      status: 403,
    });
  });

  it("fails, before any request, for a key the client cannot send", async () => {
    const capture = captureFetch([]);
    vi.stubGlobal("fetch", capture.fetch);

    expect(await verifyAndProbe(BASE_URL, { kind: "apiKey", apiKey: "mb_verify\nkey" })).toEqual({
      ok: false,
      which: "user",
      kind: "auth",
      code: "usage.invalid-value",
      message:
        'Credential field "apiKey" has a character at index 9 (U+000A) that cannot be sent in an HTTP header. Header values cannot hold a line break inside them; a value pasted across two lines is the usual cause.',
      unsent: "credential",
      server: null,
    });
    expect(capture.calls).toEqual([]);
  });

  it("names the request a transport failure never reached", async () => {
    const unreachable = [new TypeError("fetch failed"), new TypeError("fetch failed")];
    const capture = captureFetch(unreachable);
    vi.stubGlobal("fetch", capture.fetch);

    expect(await verifyAndProbe(BASE_URL, CREDENTIAL)).toEqual({
      ok: false,
      which: "user",
      kind: "network",
      code: "network.unreachable",
      endpoint: `${BASE_URL}/api/user/current`,
      message: "Could not reach Metabase: fetch failed",
      server: null,
    });
  });

  // A server too old to accept the key still says which version it is.
  it("keeps the server's properties when only the user read fails", async () => {
    const capture = captureFetch([
      jsonResponse({ message: "Unauthenticated" }, 401),
      jsonResponse({ version: { tag: "v0.57.0" }, "token-features": {} }),
    ]);
    vi.stubGlobal("fetch", capture.fetch);

    expect(await verifyAndProbe(BASE_URL, CREDENTIAL)).toEqual({
      ok: false,
      which: "user",
      kind: "auth",
      code: "auth.rejected",
      status: 401,
      endpoint: `${BASE_URL}/api/user/current`,
      message: "Unauthenticated",
      server: {
        version: { kind: "release", tag: "v0.57.0", major: 57, patch: 0 },
        edition: "oss",
        date: null,
        hash: null,
        tokenFeatures: {},
      },
    });
  });
});
