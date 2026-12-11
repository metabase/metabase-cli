import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import { ENV_DISABLE_KEYRING } from "../../core/env";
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
