import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";

import { readProfileRecord } from "../../core/auth/storage";
import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import { ENV_DISABLE_KEYRING } from "../../core/env";
import { attachTerminalToStdin, restoreStdin } from "../../runtime/stdin-mock";
import authLoginCommand from "./login";

async function loginWithoutVerifying(url: string, format: "text" | "json"): Promise<string> {
  let stdout = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  await runCommand(authLoginCommand, {
    rawArgs: [
      "--profile",
      "p1",
      "--url",
      url,
      "--api-key",
      "mb_FAKEKEY",
      "--skip-verify",
      "--format",
      format,
    ],
  });
  return stdout;
}

describe("auth login --skip-verify summary", () => {
  let home: TempConfigHome;

  beforeEach(() => {
    home = setupTempConfigHome();
    process.env[ENV_DISABLE_KEYRING] = "1";
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
  });

  afterEach(() => {
    delete process.env[ENV_DISABLE_KEYRING];
    vi.restoreAllMocks();
    home.cleanup();
  });

  it("names a URL without userinfo as given", async () => {
    expect(await loginWithoutVerifying("http://127.0.0.1:7908", "text")).toBe(
      'Saved credentials for profile "p1" (http://127.0.0.1:7908) without verifying.\n',
    );
  });

  it("masks the password of a URL's userinfo in the summary text", async () => {
    expect(await loginWithoutVerifying("http://user:FAKEPW9@127.0.0.1:7908", "text")).toBe(
      'Saved credentials for profile "p1" (http://***@127.0.0.1:7908) without verifying.\n',
    );
  });

  it("masks the password of a URL's userinfo in the summary item", async () => {
    const json = await loginWithoutVerifying("http://user:FAKEPW9@127.0.0.1:7908", "json");

    expect(parseJson(json, z.unknown())).toEqual({
      profile: "p1",
      url: "http://***@127.0.0.1:7908",
      authenticated: false,
      user: null,
      version: null,
      edition: null,
      skew: null,
      knownRange: KNOWN_RANGE,
      tokenFeatures: null,
      features: null,
    });
  });
});

describe("auth login --api-key - with a terminal on stdin", () => {
  let home: TempConfigHome;
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    attachTerminalToStdin();
  });

  afterEach(() => {
    restoreStdin();
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
    home.cleanup();
  });

  it.each([
    { given: "a profile and a URL", flags: ["--profile", "p1", "--url", "http://127.0.0.1:7908"] },
    { given: "no profile or URL", flags: [] },
  ])(
    "refuses before any prompt, saying that leaving out --api-key prompts for the key, given $given",
    async ({ flags }) => {
      const stdout: string[] = [];
      const stderr: string[] = [];
      vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
        stdout.push(String(chunk));
        return true;
      });
      vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
        stderr.push(String(chunk));
        return true;
      });

      await runCommand(authLoginCommand, {
        rawArgs: [...flags, "--api-key", "-", "--format", "json"],
      });

      expect(stdout).toEqual([]);
      expect(parseJson(stderr.join(""), z.unknown(), { source: "stderr" })).toEqual({
        ok: false,
        error: {
          category: "config",
          code: "usage.missing-argument",
          message:
            "--api-key - reads the key from piped stdin, but stdin is a terminal; pipe the key in or omit --api-key to be prompted",
          remedies: [],
          exitCode: 2,
        },
      });
      expect(process.exitCode).toBe(2);
    },
  );
});

describe("auth login --skip-verify with a key no request can carry", () => {
  let home: TempConfigHome;

  beforeEach(() => {
    home = setupTempConfigHome();
    process.env[ENV_DISABLE_KEYRING] = "1";
    process.exitCode = 0;
  });

  afterEach(() => {
    delete process.env[ENV_DISABLE_KEYRING];
    process.exitCode = undefined;
    vi.restoreAllMocks();
    home.cleanup();
  });

  it("refuses the key with exit 2, saving nothing and quoting none of it", async () => {
    let stdout = "";
    let stderr = "";
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });

    await runCommand(authLoginCommand, {
      rawArgs: [
        "--profile",
        "p1",
        "--url",
        "http://127.0.0.1:7908",
        "--api-key",
        "mb_FAKE\nKEY",
        "--skip-verify",
        "--format",
        "text",
      ],
    });

    expect(process.exitCode).toBe(2);
    expect(stdout).toBe("");
    expect(stderr).toBe(
      "warning: --api-key is visible in shell history and process listings — pipe the key on stdin or set MB_API_KEY instead\n" +
        'Credential field "apiKey" has a character at index 7 (U+000A) that cannot be sent in an HTTP header. Header values cannot hold a line break inside them; a value pasted across two lines is the usual cause.\n',
    );
    expect(await readProfileRecord("p1")).toBeNull();
  });
});
