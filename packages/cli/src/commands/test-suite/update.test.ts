import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import testSuiteUpdateCommand from "./update";

const EMPTIED_SUITE = {
  id: 5,
  entity_id: "x8Gq1V2nYk3bJ0p9aLrTe",
  name: "nightly",
  description: null,
  creator_id: 1,
  members: [],
  created_at: "2026-12-10T00:00:00Z",
  updated_at: "2026-12-10T00:00:00Z",
};

describe("test-suite update command", () => {
  let home: TempConfigHome;
  let stderr: string;
  let previousExitCode: typeof process.exitCode;
  let previousStdinTty: boolean;

  beforeEach(() => {
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    previousStdinTty = process.stdin.isTTY;
    process.stdin.isTTY = false;
    stderr = "";
    process.env["MB_URL"] = "https://mb.example.com";
    process.env["MB_API_KEY"] = "mb_suite_update_test_key";
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    process.stdin.isTTY = previousStdinTty;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  function emptySuite(extra: string[]): Promise<unknown> {
    const rawArgs = ["--id", "5", "--body", '{"members":[]}', "--json", ...extra];
    return runCommand(testSuiteUpdateCommand, { rawArgs });
  }

  it("refuses `members: []` off a terminal without --yes, and sends nothing", async () => {
    const capture = captureFetch([]);
    vi.stubGlobal("fetch", capture.fetch);

    await emptySuite([]);

    expect(process.exitCode).toBe(2);
    expect(parseJson(stderr, z.unknown())).toEqual({
      ok: false,
      error: {
        category: "config",
        code: "usage.missing-argument",
        message:
          "refusing to remove every member of test suite 5 without confirmation — pass --yes to proceed non-interactively",
        remedies: [],
        exitCode: 2,
      },
    });
    expect(capture.calls).toEqual([]);
  });

  it("sends `members: []` with --yes", async () => {
    const capture = captureFetch([jsonResponse(EMPTIED_SUITE)]);
    vi.stubGlobal("fetch", capture.fetch);

    await emptySuite(["--yes"]);

    expect(process.exitCode).toBeUndefined();
    expect(capture.calls.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
      { method: "PUT", url: "https://mb.example.com/api/ee/test-suite/5", body: '{"members":[]}' },
    ]);
  });
});
