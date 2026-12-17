import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import testFixtureCreateCommand from "./create";

const BODY =
  '{"name":"two paid orders","columns":[{"name":"status","cast_type":"TEXT"}],"rows":[{"status":"paid"},{"status":"paid"}]}';

const CREATED = {
  format: "rows",
  columns: [{ name: "status", cast_type: "TEXT" }],
  name: "two paid orders",
  creator_id: 3,
  rows: [{ status: "paid" }, { status: "paid" }],
  updated_at: "2026-12-15T22:16:24.862114Z",
  id: 2,
  entity_id: "eF2BAE3c8h6zQrp3wMNOq",
  created_at: "2026-12-15T22:16:24.862114Z",
};

describe("test-fixture create command", () => {
  let home: TempConfigHome;
  let stdout: string;
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    stdout = "";
    process.env["MB_URL"] = "https://mb.example.com";
    process.env["MB_API_KEY"] = "mb_fixture_create_test_key";
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  it("names the created fixture's id and entity id in text", async () => {
    vi.stubGlobal("fetch", captureFetch([jsonResponse(CREATED)]).fetch);

    await runCommand(testFixtureCreateCommand, { rawArgs: ["--body", BODY, "--format", "text"] });

    expect(process.exitCode).toBeUndefined();
    expect(stdout).toBe(
      'Created test fixture 2 "two paid orders" (entity id eF2BAE3c8h6zQrp3wMNOq).\n',
    );
  });
});
