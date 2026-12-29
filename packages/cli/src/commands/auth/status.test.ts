import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ZodType } from "zod";

import { parseJson } from "@metabase/client/json";
import type { ServerInfo } from "@metabase/client/version/probe";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { createServerProfile } from "@metabase/client/version/profile";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

import authStatusCommand, { AuthStatus } from "./status";
import { writeOAuthProfile, writeProbeResult, writeProfile } from "../../core/auth/storage";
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

const PROBED_AT = "2026-03-04T05:06:07.000Z";

describe("auth status command", () => {
  let home: TempConfigHome;

  beforeEach(() => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(PROBED_AT));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    home.cleanup();
  });

  it("emits JSON with present=false when no creds", async () => {
    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus)).toEqual({
      profile: "default",
      present: false,
      url: null,
      method: null,
      user: null,
      version: null,
      edition: null,
      skew: null,
      knownRange: KNOWN_RANGE,
      tokenFeatures: null,
      features: null,
      lastProbedAt: null,
      lastFailure: null,
    });
  });

  it("emits JSON with present=true and the sanitized URL when creds are stored without a probe", async () => {
    await writeProfile({ url: "https://m.example.com", apiKey: "secret" });
    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus)).toEqual({
      profile: "default",
      present: true,
      url: "https://m.example.com",
      method: "apiKey",
      user: null,
      version: null,
      edition: null,
      skew: null,
      knownRange: KNOWN_RANGE,
      tokenFeatures: null,
      features: null,
      lastProbedAt: null,
      lastFailure: null,
    });
  });

  // Older logins saved such a URL without parsing it, as one whose password holds an unencoded `?`.
  it("masks the password of a stored URL that doesn't parse", async () => {
    await writeProfile({ url: "https://reader:hunt?er2@exa mple.com", apiKey: "secret" });
    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus)).toEqual({
      profile: "default",
      present: true,
      url: "https://***@exa mple.com",
      method: "apiKey",
      user: null,
      version: null,
      edition: null,
      skew: null,
      knownRange: KNOWN_RANGE,
      tokenFeatures: null,
      features: null,
      lastProbedAt: null,
      lastFailure: null,
    });
    for (const part of ["hunt", "er2"]) {
      expect(capture.chunks.join("")).not.toContain(part);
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
      await writeProfile({ url: stored, apiKey: "secret" });
      const capture = captureStdout();
      const stderr = captureWrites(process.stderr);
      await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
      expect(capture.parse(AuthStatus)).toEqual({
        profile: "default",
        present: true,
        url: shown,
        method: "apiKey",
        user: null,
        version: null,
        edition: null,
        skew: null,
        knownRange: KNOWN_RANGE,
        tokenFeatures: null,
        features: null,
        lastProbedAt: null,
        lastFailure: null,
      });
      expect(capture.chunks.join("") + stderr.join("")).not.toContain("s3cret");
    },
  );

  // Each parses, with the user as its host and the password's start as its port.
  it.each([
    "http://ada:12/ss@h.example",
    "http://ada:12?ss@h.example",
    "http://ada:12#ss@h.example",
  ])("shows no part of the password of the stored URL %s", async (stored) => {
    await writeProfile({ url: stored, apiKey: "secret" });
    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus).url).toBe("http://***@h.example");
  });

  it.each([
    ["https://h.example/@team", "https://h.example/@team"],
    ["https://h.example:3000/@team", "https://***@team"],
  ])("shows the stored URL %s, with an `@` in its path, as %s", async (stored, shown) => {
    await writeProfile({ url: stored, apiKey: "secret" });
    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus).url).toBe(shown);
  });

  it("reports method=oauth for a profile holding an OAuth credential", async () => {
    await writeOAuthProfile("https://m.example.com", {
      kind: "oauth",
      accessToken: "acc",
      refreshToken: "ref",
      expiresAt: "2026-06-08T13:00:00.000Z",
      clientId: "c1",
    });
    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus).method).toBe("oauth");
  });

  it("surfaces the cached probe and what this CLI derives from it when one exists", async () => {
    await writeProfile({ url: "https://m.example.com", apiKey: "secret" });
    const server: ServerInfo = {
      edition: "oss",
      version: { kind: "release", tag: "v0.58.7", major: 58, patch: 7 },
      date: null,
      hash: null,
      tokenFeatures: null,
    };
    await writeProbeResult("default", {
      user: { id: 42, name: "Alice", isAdmin: true },
      server,
    });

    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus)).toEqual({
      profile: "default",
      present: true,
      url: "https://m.example.com",
      method: "apiKey",
      user: { id: 42, name: "Alice", isAdmin: true },
      version: { kind: "release", tag: "v0.58.7", major: 58, patch: 7 },
      edition: "oss",
      skew: "supported",
      knownRange: KNOWN_RANGE,
      tokenFeatures: null,
      features: createServerProfile(server).features,
      lastProbedAt: PROBED_AT,
      lastFailure: null,
    });
  });

  it("reports a cached probe above the known range as newer-than-known with an EE edition read off the tag", async () => {
    await writeProfile({ url: "https://m.example.com", apiKey: "secret" });
    const beyond = KNOWN_RANGE.max + 5;
    const server: ServerInfo = {
      edition: "ee",
      version: { kind: "release", tag: `v1.${beyond}.0`, major: beyond, patch: 0 },
      date: null,
      hash: null,
      tokenFeatures: { library: true },
    };
    await writeProbeResult("default", {
      user: { id: 42, name: "Alice", isAdmin: true },
      server,
    });

    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus)).toEqual({
      profile: "default",
      present: true,
      url: "https://m.example.com",
      method: "apiKey",
      user: { id: 42, name: "Alice", isAdmin: true },
      version: { kind: "release", tag: `v1.${beyond}.0`, major: beyond, patch: 0 },
      edition: "ee",
      skew: "newer-than-known",
      knownRange: KNOWN_RANGE,
      tokenFeatures: { library: true },
      features: createServerProfile(server).features,
      lastProbedAt: PROBED_AT,
      lastFailure: null,
    });
  });
});
