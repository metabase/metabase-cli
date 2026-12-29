import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z, ZodType } from "zod";

import type { Credential, OAuthCredential } from "@metabase/client/auth/credential";
import { parseJson } from "@metabase/client/json";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";
import type { ServerInfo } from "@metabase/client/version/probe";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { createServerProfile } from "@metabase/client/version/profile";
import type { ProfileRecord } from "../../core/auth/profile-record";
import type { Verification } from "../../core/auth/verify";

const hoisted = vi.hoisted(() => {
  const probed: string[] = [];
  return {
    store: new Map<string, string>(),
    controls: { broken: false },
    // `unmocked` names the credentials the real `verifyAndProbe` verifies.
    verify: { results: new Map<string, Verification>(), probed, unmocked: new Set<string>() },
  };
});

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

vi.mock("../../core/auth/verify", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../core/auth/verify")>();
  return {
    verifyAndProbe: async (
      url: string,
      credential: Credential,
      options: Parameters<typeof real.verifyAndProbe>[2],
    ): Promise<Verification> => {
      const key = credential.kind === "apiKey" ? credential.apiKey : credential.accessToken;
      hoisted.verify.probed.push(key);
      if (hoisted.verify.unmocked.has(key)) {
        return real.verifyAndProbe(url, credential, options);
      }
      const result = hoisted.verify.results.get(key);
      if (result === undefined) {
        throw new Error(`no verifyAndProbe result configured for credential "${key}"`);
      }
      return result;
    },
  };
});

import authListCommand, { AuthProfileListEnvelope } from "./list";
import { readProfileRecord, writeOAuthProfile, writeProfile } from "../../core/auth/storage";
import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import { captureWrites } from "../../output/write-capture";

interface CapturedStdout {
  chunks: string[];
  parse: <T>(schema: ZodType<T>) => T;
}

function captureStdout(): CapturedStdout {
  const chunks: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    if (typeof chunk === "string") {
      chunks.push(chunk);
    } else if (chunk instanceof Uint8Array) {
      chunks.push(Buffer.from(chunk).toString("utf8"));
    }
    return true;
  });
  return {
    chunks,
    parse: <T>(schema: ZodType<T>) => parseJson(chunks.join(""), schema, { source: "stdout" }),
  };
}

type AuthProfileEntry = z.infer<typeof AuthProfileListEnvelope>["data"][number];

const PROBED_AT = "2026-03-04T05:06:07.000Z";
const OAUTH: OAuthCredential = {
  kind: "oauth",
  accessToken: "acc-1",
  refreshToken: "ref-1",
  expiresAt: "2099-01-01T00:00:00.000Z",
  clientId: "c1",
};
const LATER = "2026-03-04T06:00:00.000Z";

function successServer(): ServerInfo {
  return {
    edition: "oss",
    version: { kind: "release", tag: "v0.58.7", major: 58, patch: 7 },
    date: null,
    hash: null,
    tokenFeatures: null,
  };
}

function successVerify(): Verification {
  return {
    ok: true,
    user: { id: 1, name: "Tester", isAdmin: true },
    server: successServer(),
  };
}

function okEntry(profile: string, url: string): AuthProfileEntry {
  return {
    profile,
    url,
    method: "apiKey",
    authenticated: true,
    status: "ok",
    user: { id: 1, name: "Tester", isAdmin: true },
    version: { kind: "release", tag: "v0.58.7", major: 58, patch: 7 },
    edition: "oss",
    skew: "supported",
    knownRange: KNOWN_RANGE,
    tokenFeatures: null,
    features: createServerProfile(successServer()).features,
    lastProbedAt: PROBED_AT,
    lastFailure: null,
  };
}

function probedRecord(name: string, url: string): ProfileRecord {
  return {
    name,
    url,
    apiKey: null,
    oauth: null,
    worktree: null,
    lastProbe: {
      at: PROBED_AT,
      edition: "oss",
      version: { kind: "release", tag: "v0.58.7", major: 58, patch: 7 },
      date: null,
      hash: null,
      tokenFeatures: null,
      user: { id: 1, name: "Tester", isAdmin: true },
    },
    lastFailure: null,
  };
}

describe("auth list command", () => {
  let home: TempConfigHome;

  beforeEach(() => {
    hoisted.store.clear();
    hoisted.verify.results.clear();
    hoisted.verify.probed.length = 0;
    hoisted.verify.unmocked.clear();
    home = setupTempConfigHome();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(PROBED_AT));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  it("emits an empty envelope when no profiles are stored", async () => {
    const capture = captureStdout();
    await runCommand(authListCommand, { rawArgs: ["--json"] });
    expect(capture.parse(AuthProfileListEnvelope)).toEqual({
      data: [],
      returned: 0,
      offset: 0,
      total: 0,
      has_more: false,
      next_offset: null,
    });
  });

  it("probes each stored profile and writes the refreshed lastProbe to disk", async () => {
    hoisted.verify.results.set("k1", successVerify());
    hoisted.verify.results.set("k2", successVerify());
    await writeProfile({ url: "https://staging.example.com/path?x=1", apiKey: "k1" }, "staging");
    await writeProfile({ url: "https://prod.example.com", apiKey: "k2" }, "prod");

    const capture = captureStdout();
    await runCommand(authListCommand, { rawArgs: ["--json"] });

    // The subpath survives (instances hosted under a path stay distinguishable); query is dropped.
    expect(capture.parse(AuthProfileListEnvelope)).toEqual({
      data: [
        okEntry("staging", "https://staging.example.com/path"),
        okEntry("prod", "https://prod.example.com"),
      ],
      returned: 2,
      offset: 0,
      total: 2,
      has_more: false,
      next_offset: null,
    });
    expect(await readProfileRecord("staging")).toEqual(
      probedRecord("staging", "https://staging.example.com/path?x=1"),
    );
  });

  it("renders Auth failed status, footer line, and persists lastFailure on a 401 response", async () => {
    hoisted.verify.results.set("revoked", {
      ok: false,
      which: "user",
      kind: "auth",
      code: "auth.rejected",
      status: 401,
      message: "Invalid or unauthorized API key",
      server: null,
    });
    await writeProfile({ url: "https://m.example.com", apiKey: "revoked" }, "revoked_profile");

    const capture = captureStdout();
    const stderr = captureWrites(process.stderr);
    await runCommand(authListCommand, { rawArgs: ["--json"] });

    const failure = { at: PROBED_AT, kind: "auth", reason: "Invalid or unauthorized API key" };
    expect(capture.parse(AuthProfileListEnvelope).data).toEqual([
      {
        profile: "revoked_profile",
        url: "https://m.example.com",
        method: "apiKey",
        authenticated: false,
        status: "auth-failed",
        user: null,
        version: null,
        edition: null,
        skew: null,
        knownRange: KNOWN_RANGE,
        tokenFeatures: null,
        features: null,
        lastProbedAt: null,
        lastFailure: failure,
      },
    ]);
    expect(await readProfileRecord("revoked_profile")).toEqual({
      name: "revoked_profile",
      url: "https://m.example.com",
      apiKey: null,
      oauth: null,
      worktree: null,
      lastProbe: null,
      lastFailure: failure,
    });

    expect(stderr.join("")).toContain(
      "revoked_profile: Invalid or unauthorized API key. Run `mb auth login --profile revoked_profile` to update the token.",
    );
  });

  it("lists a profile whose stored key the client cannot send as failed, beside the others", async () => {
    vi.stubGlobal("fetch", captureFetch([]).fetch);
    hoisted.verify.results.set("good", successVerify());
    hoisted.verify.unmocked.add("mb_bad\nkey");
    await writeProfile({ url: "https://good.example.com", apiKey: "good" }, "good");
    await writeProfile({ url: "https://bad.example.com", apiKey: "mb_bad\nkey" }, "bad");

    const capture = captureStdout();
    const stderr = captureWrites(process.stderr);
    await runCommand(authListCommand, { rawArgs: ["--json"] });

    const reason =
      'Credential field "apiKey" has a character at index 6 (U+000A) that cannot be sent in an HTTP header. Header values cannot hold a line break inside them; a value pasted across two lines is the usual cause.';
    expect(capture.parse(AuthProfileListEnvelope)).toEqual({
      data: [
        okEntry("good", "https://good.example.com"),
        {
          profile: "bad",
          url: "https://bad.example.com",
          method: "apiKey",
          authenticated: false,
          status: "auth-failed",
          user: null,
          version: null,
          edition: null,
          skew: null,
          knownRange: KNOWN_RANGE,
          tokenFeatures: null,
          features: null,
          lastProbedAt: null,
          lastFailure: { at: PROBED_AT, kind: "auth", reason },
        },
      ],
      returned: 2,
      offset: 0,
      total: 2,
      has_more: false,
      next_offset: null,
    });
    expect(stderr.join("")).toContain(
      'bad: Credential field "apiKey" has a character at index 6 (U+000A) that cannot be sent in an HTTP header. Header values cannot hold a line break inside them; a value pasted across two lines is the usual cause. Run `mb auth login --profile bad` to update the token.',
    );
  });

  it("lists a profile whose refresh the server refuses as auth-failed, naming the login once", async () => {
    const capture = captureStdout();
    const stderr = captureWrites(process.stderr);
    vi.stubGlobal(
      "fetch",
      captureFetch([
        jsonResponse("Unauthenticated", 401),
        jsonResponse("Unauthenticated", 401),
        jsonResponse({
          issuer: "https://m.example.com",
          authorization_endpoint: "https://m.example.com/oauth/authorize",
          token_endpoint: "https://m.example.com/oauth/token",
        }),
        jsonResponse({ error: "invalid_grant" }, 400),
      ]).fetch,
    );
    hoisted.verify.unmocked.add("acc-1");
    await writeOAuthProfile("https://m.example.com", OAUTH, "revoked");

    await runCommand(authListCommand, { rawArgs: ["--json"] });

    const reason =
      "OAuth token refresh failed (400): invalid_grant — run `mb auth login --profile revoked` to log in again";
    expect(capture.parse(AuthProfileListEnvelope).data).toEqual([
      {
        profile: "revoked",
        url: "https://m.example.com",
        method: "oauth",
        authenticated: false,
        status: "auth-failed",
        user: null,
        version: null,
        edition: null,
        skew: null,
        knownRange: KNOWN_RANGE,
        tokenFeatures: null,
        features: null,
        lastProbedAt: null,
        lastFailure: { at: PROBED_AT, kind: "auth", reason },
      },
    ]);
    expect(stderr.join("")).toBe(`revoked: ${reason}.\n`);
  });

  it("lists a profile whose stored URL the client cannot send as a server error", async () => {
    vi.stubGlobal("fetch", captureFetch([]).fetch);
    hoisted.verify.unmocked.add("mb_good-key");
    await writeProfile({ url: "ftp://bad.example.com", apiKey: "mb_good-key" }, "bad_url");

    const capture = captureStdout();
    const stderr = captureWrites(process.stderr);
    await runCommand(authListCommand, { rawArgs: ["--json"] });

    expect(capture.parse(AuthProfileListEnvelope).data).toEqual([
      {
        profile: "bad_url",
        url: "ftp://bad.example.com",
        method: "apiKey",
        authenticated: false,
        status: "server-error",
        user: null,
        version: null,
        edition: null,
        skew: null,
        knownRange: KNOWN_RANGE,
        tokenFeatures: null,
        features: null,
        lastProbedAt: null,
        lastFailure: {
          at: PROBED_AT,
          kind: "server",
          reason: "URL must start with http:// or https://",
        },
      },
    ]);
    expect(stderr.join("")).toBe("");
  });

  // Older logins saved such a URL without parsing it, as one whose password holds an unencoded `/`.
  it("lists every profile when one's stored URL doesn't parse, masking that URL's password", async () => {
    vi.stubGlobal("fetch", captureFetch([]).fetch);
    hoisted.verify.results.set("good", successVerify());
    hoisted.verify.unmocked.add("mb_good-key");
    await writeProfile({ url: "https://good.example.com", apiKey: "good" }, "good");
    await writeProfile({ url: "http://ada:hunt/er2@exa mple.com", apiKey: "mb_good-key" }, "bad");

    const capture = captureStdout();
    const stderr = captureWrites(process.stderr);
    await runCommand(authListCommand, { rawArgs: ["--json"] });

    expect(capture.parse(AuthProfileListEnvelope).data).toEqual([
      okEntry("good", "https://good.example.com"),
      {
        profile: "bad",
        url: "http://***@exa mple.com",
        method: "apiKey",
        authenticated: false,
        status: "server-error",
        user: null,
        version: null,
        edition: null,
        skew: null,
        knownRange: KNOWN_RANGE,
        tokenFeatures: null,
        features: null,
        lastProbedAt: null,
        lastFailure: {
          at: PROBED_AT,
          kind: "server",
          reason: "URL must have a valid host and port",
        },
      },
    ]);
    for (const part of ["hunt", "er2"]) {
      expect(capture.chunks.join("") + stderr.join("")).not.toContain(part);
    }
  });

  // None starts with `http://` or `https://`, yet the URL parser reads a password in each.
  it.each([
    { stored: "https:/ada:s3cret@mb.example.invalid", shown: "https://mb.example.invalid" },
    { stored: "https:\\\\ada:s3cret@mb.example.invalid", shown: "https://mb.example.invalid" },
    { stored: "ftp:ada:s3cret@mb.example.invalid", shown: "ftp://mb.example.invalid" },
  ])(
    "shows the stored URL $stored the client refuses as $shown, without its password",
    async ({ stored, shown }) => {
      vi.stubGlobal("fetch", captureFetch([]).fetch);
      hoisted.verify.unmocked.add("mb_good-key");
      await writeProfile({ url: stored, apiKey: "mb_good-key" }, "bad_url");

      const capture = captureStdout();
      const stderr = captureWrites(process.stderr);
      await runCommand(authListCommand, { rawArgs: ["--json"] });

      expect(capture.parse(AuthProfileListEnvelope).data).toEqual([
        {
          profile: "bad_url",
          url: shown,
          method: "apiKey",
          authenticated: false,
          status: "server-error",
          user: null,
          version: null,
          edition: null,
          skew: null,
          knownRange: KNOWN_RANGE,
          tokenFeatures: null,
          features: null,
          lastProbedAt: null,
          lastFailure: {
            at: PROBED_AT,
            kind: "server",
            reason: "URL must start with http:// or https://",
          },
        },
      ]);
      expect(capture.chunks.join("") + stderr.join("")).not.toContain("s3cret");
    },
  );

  it("shows no part of a stored URL's password that reads as a port", async () => {
    hoisted.verify.results.set("good", successVerify());
    await writeProfile({ url: "http://ada:12/ss@h.example", apiKey: "good" }, "misread");

    const capture = captureStdout();
    await runCommand(authListCommand, { rawArgs: ["--json"] });

    expect(capture.parse(AuthProfileListEnvelope).data).toEqual([
      okEntry("misread", "http://***@h.example"),
    ]);
  });

  it("probes only the profiles the window displays", async () => {
    hoisted.verify.results.set("k1", successVerify());
    hoisted.verify.results.set("k2", successVerify());
    await writeProfile({ url: "https://staging.example.com", apiKey: "k1" }, "staging");
    await writeProfile({ url: "https://prod.example.com", apiKey: "k2" }, "prod");

    captureStdout();
    await runCommand(authListCommand, { rawArgs: ["--json", "--limit", "1"] });

    expect(hoisted.verify.probed).toEqual(["k1"]);
  });

  it("warns only about the profiles the window displays", async () => {
    hoisted.verify.results.set("good", successVerify());
    hoisted.verify.results.set("revoked", {
      ok: false,
      which: "user",
      kind: "auth",
      code: "auth.rejected",
      status: 401,
      message: "Invalid or unauthorized API key",
      server: null,
    });
    await writeProfile({ url: "https://shown.example.com", apiKey: "good" }, "shown");
    await writeProfile({ url: "https://unseen.example.com", apiKey: "revoked" }, "unseen");

    captureStdout();
    const stderr = captureWrites(process.stderr);
    await runCommand(authListCommand, { rawArgs: ["--json", "--limit", "1"] });

    expect(stderr.join("")).toBe("");
  });

  it("counts every stored profile in the envelope even though it probed one", async () => {
    hoisted.verify.results.set("k1", successVerify());
    hoisted.verify.results.set("k2", successVerify());
    await writeProfile({ url: "https://staging.example.com", apiKey: "k1" }, "staging");
    await writeProfile({ url: "https://prod.example.com", apiKey: "k2" }, "prod");

    const capture = captureStdout();
    await runCommand(authListCommand, { rawArgs: ["--json", "--limit", "1"] });

    expect(capture.parse(AuthProfileListEnvelope)).toEqual({
      data: [okEntry("staging", "https://staging.example.com")],
      returned: 1,
      offset: 0,
      limit: 1,
      total: 2,
      has_more: true,
      next_offset: 1,
    });
  });

  it("preserves the previous lastProbe and apiKey on a failed refresh", async () => {
    captureStdout();
    hoisted.verify.results.set("good", successVerify());
    await writeProfile({ url: "https://m.example.com", apiKey: "good" }, "stable");

    await runCommand(authListCommand, { rawArgs: ["--json"] });
    expect(await readProfileRecord("stable")).toEqual(
      probedRecord("stable", "https://m.example.com"),
    );

    vi.setSystemTime(new Date(LATER));
    hoisted.verify.results.set("good", {
      ok: false,
      which: "server",
      kind: "network",
      code: "network.unreachable",
      message: "Could not reach Metabase: getaddrinfo ENOTFOUND",
      server: null,
    });
    await runCommand(authListCommand, { rawArgs: ["--json"] });

    expect(await readProfileRecord("stable")).toEqual({
      ...probedRecord("stable", "https://m.example.com"),
      lastFailure: {
        at: LATER,
        kind: "network",
        reason: "Could not reach Metabase: getaddrinfo ENOTFOUND",
      },
    });
    expect(hoisted.store.get("metabase-cli:profile:stable:apiKey")).toBe("good");
  });
});
