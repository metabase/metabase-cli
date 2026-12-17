import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import { captureFetch } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import testFixtureDeleteCommand from "./delete";

const NO_CONTENT_STATUS = 204;

describe("test-fixture delete command", () => {
  let home: TempConfigHome;
  let stdout: string;
  let stderr: string;
  let previousExitCode: typeof process.exitCode;
  let previousStdinTty: boolean;

  beforeEach(() => {
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    previousStdinTty = process.stdin.isTTY;
    process.stdin.isTTY = false;
    stdout = "";
    stderr = "";
    process.env["MB_URL"] = "https://mb.example.com";
    process.env["MB_API_KEY"] = "mb_fixture_delete_test_key";
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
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

  it("refuses off a terminal without --yes, and sends nothing", async () => {
    const capture = captureFetch([]);
    vi.stubGlobal("fetch", capture.fetch);

    await runCommand(testFixtureDeleteCommand, { rawArgs: ["--id", "7", "--json"] });

    expect(process.exitCode).toBe(2);
    expect(parseJson(stderr, z.unknown())).toEqual({
      ok: false,
      error: {
        category: "config",
        code: "usage.missing-argument",
        message:
          "refusing to delete 7 without confirmation — pass --yes to proceed non-interactively",
        remedies: [],
        exitCode: 2,
      },
    });
    expect(capture.calls).toEqual([]);
  });

  it("sends the DELETE with --yes", async () => {
    const capture = captureFetch([new Response(null, { status: NO_CONTENT_STATUS })]);
    vi.stubGlobal("fetch", capture.fetch);

    await runCommand(testFixtureDeleteCommand, { rawArgs: ["--id", "7", "--yes", "--json"] });

    expect(process.exitCode).toBeUndefined();
    expect(capture.calls.map(({ method, url }) => ({ method, url }))).toEqual([
      { method: "DELETE", url: "https://mb.example.com/api/ee/test-fixture/7" },
    ]);
    expect(parseJson(stdout, z.unknown())).toEqual({ id: 7, deleted: true, aborted: false });
  });
});
