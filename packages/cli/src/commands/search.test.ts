import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { captureFetch, jsonResponse, probeResponse } from "@metabase/client/testing/fetch-capture";
import { createServerProfile } from "@metabase/client/version/profile";

import { probeAt, setupTempConfigHome, type TempConfigHome } from "../core/auth/temp-config-home";
import { showUsage, showUsageJson } from "../output/help";
import { buildHelpEntry } from "../runtime/command-help";
import search from "./search";

describe("search compatibility", () => {
  let home: TempConfigHome;
  let previousExitCode: typeof process.exitCode;
  let stdout: string[];
  let stderr: string[];

  beforeEach(() => {
    home = setupTempConfigHome();
    for (const name of ["URL", "API_KEY", "PROFILE", "SKIP_PREFLIGHT"]) {
      delete process.env[`MB_${name}`];
      delete process.env[`METABASE_${name}`];
    }
    previousExitCode = process.exitCode;
    process.exitCode = 0;
    stdout = [];
    stderr = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk, encoding, callback) => {
      stdout.push(String(chunk));
      const done = typeof encoding === "function" ? encoding : callback;
      done?.(null);
      return true;
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr.push(String(chunk));
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
    process.exitCode = previousExitCode;
  });

  it.each([66, 67])("preserves verified-only filtering on v%s", async (major) => {
    const profile = createServerProfile(probeAt(major, { content_verification: true }));
    const capture = captureFetch([probeResponse(profile), jsonResponse({ data: [], total: 0 })]);
    vi.stubGlobal("fetch", capture.fetch);

    await runCommand(search, {
      rawArgs: [
        "orders",
        "--no-curated",
        "--verified",
        "--url",
        "https://mb.example.com",
        "--api-key",
        "fixture-key",
        "--json",
      ],
    });

    expect(process.exitCode, stderr.join("")).toBe(0);
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/api/session/properties",
      "https://mb.example.com/api/search?q=orders&limit=20&offset=0&verified=true",
    ]);
  });

  it("rejects two enabled filters before authentication or HTTP", async () => {
    const flags = ["--curated", "--verified"];
    const capture = captureFetch([]);
    vi.stubGlobal("fetch", capture.fetch);

    await runCommand(search, { rawArgs: ["orders", ...flags, "--json"] });

    expect(process.exitCode).toBe(2);
    expect(stderr.join("")).toContain("Supply either --curated or --verified, not both.");
    expect(capture.calls).toEqual([]);
  });

  it("omits --no-verified without probing", async () => {
    const capture = captureFetch([jsonResponse({ data: [], total: 0 })]);
    vi.stubGlobal("fetch", capture.fetch);

    await runCommand(search, {
      rawArgs: [
        "orders",
        "--no-curated",
        "--no-verified",
        "--url",
        "https://mb.example.com",
        "--api-key",
        "fixture-key",
        "--json",
      ],
    });

    expect(process.exitCode, stderr.join("")).toBe(0);
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/api/search?q=orders&limit=20&offset=0",
    ]);
  });

  it("shows both filters in text help and machine-readable discovery", async () => {
    await showUsage(search, undefined, "mb search");
    expect(stdout.join("")).toContain("--curated");
    expect(stdout.join("")).toContain("--verified");

    const entry = await buildHelpEntry(search, ["search"]);
    expect(entry.args.map((arg) => arg.name)).toContain("curated");
    expect(entry.args.map((arg) => arg.name)).toContain("verified");

    stdout.length = 0;
    await showUsageJson(search, "mb search");
    expect(stdout.join("")).toContain('"name":"verified"');
  });
});
