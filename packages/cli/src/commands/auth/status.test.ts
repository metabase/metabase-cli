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
import { ENV_API_KEY, ENV_URL } from "../../core/env";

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
    vi.stubEnv(ENV_URL, undefined);
    vi.stubEnv(ENV_API_KEY, undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(PROBED_AT));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    home.cleanup();
  });

  it("emits JSON with present=false when no creds", async () => {
    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus)).toEqual({
      profile: "default",
      source: "profile",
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
      source: "profile",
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

  it("reports the MB_URL and MB_API_KEY connection every command makes, not the stored profile", async () => {
    await writeProfile({ url: "https://stored.example.com", apiKey: "stored-secret" });
    await writeProbeResult("default", {
      user: { id: 42, name: "Alice", isAdmin: true },
      server: {
        edition: "oss",
        version: { kind: "release", tag: "v0.58.7", major: 58, patch: 7 },
        date: null,
        hash: null,
        tokenFeatures: null,
      },
    });
    vi.stubEnv(ENV_URL, "https://env.example.com");
    vi.stubEnv(ENV_API_KEY, "env-secret");
    const capture = captureStdout();
    await runCommand(authStatusCommand, { rawArgs: ["--profile", "default", "--json"] });
    expect(capture.parse(AuthStatus)).toEqual({
      profile: "default",
      source: "env",
      present: true,
      url: "https://env.example.com",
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

  it.each([
    ["an encoded @", "http://user:p%40not-a-real-password@127.0.0.1:9124/metabase"],
    [
      "an unencoded slash after digits",
      "http://user:12/not-a-real-password@127.0.0.1:9124/metabase",
    ],
  ])("prints no part of an MB_URL password that holds %s", async (_case, url) => {
    vi.stubEnv(ENV_URL, url);
    vi.stubEnv(ENV_API_KEY, "env-secret");
    const previousExitCode = process.exitCode;
    let stderr = "";
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
    const capture = captureStdout();
    try {
      await runCommand(authStatusCommand, { rawArgs: ["--json"] });

      expect(capture.chunks.join("") + stderr).not.toContain("not-a-real-password");
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  it("refuses an MB_URL every other command refuses, rather than showing it", async () => {
    vi.stubEnv(ENV_URL, "localhost:3000");
    vi.stubEnv(ENV_API_KEY, "env-secret");
    const previousExitCode = process.exitCode;
    let stderr = "";
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
    const capture = captureStdout();
    try {
      await runCommand(authStatusCommand, { rawArgs: ["--json"] });
      expect({ exitCode: process.exitCode, stdout: capture.chunks.join("") }).toEqual({
        exitCode: 2,
        stdout: "",
      });
      expect(stderr).toContain('"category":"config"');
      expect(stderr).toContain('"message":"URL must start with http:// or https://"');
    } finally {
      process.exitCode = previousExitCode;
    }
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
      source: "profile",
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
      source: "profile",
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
