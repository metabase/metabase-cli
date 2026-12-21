import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import testFixtureListCommand from "./list";

const FIXTURE = {
  format: "rows",
  columns: [
    { name: "id", cast_type: "INTEGER" },
    { name: "status", cast_type: "TEXT" },
  ],
  name: "three paid orders",
  creator_id: 3,
  rows: [
    { id: 1, status: "paid" },
    { id: 2, status: "paid" },
    { id: 3, status: "paid" },
  ],
  updated_at: "2026-12-15T22:16:24.862114Z",
  id: 2,
  entity_id: "eF2BAE3c8h6zQrp3wMNOq",
  created_at: "2026-12-15T22:16:24.862114Z",
};

describe("test-fixture list command", () => {
  let home: TempConfigHome;
  let stdout: string;
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    stdout = "";
    process.env["MB_URL"] = "https://mb.example.com";
    process.env["MB_API_KEY"] = "mb_fixture_list_test_key";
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

  it("lists each fixture without its rows", async () => {
    vi.stubGlobal("fetch", captureFetch([jsonResponse([FIXTURE])]).fetch);

    await runCommand(testFixtureListCommand, { rawArgs: ["--json"] });

    expect(process.exitCode).toBeUndefined();
    expect(parseJson(stdout, z.unknown())).toEqual({
      data: [
        {
          id: 2,
          entity_id: "eF2BAE3c8h6zQrp3wMNOq",
          name: "three paid orders",
          columns: [
            { name: "id", cast_type: "INTEGER" },
            { name: "status", cast_type: "TEXT" },
          ],
        },
      ],
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("shows how many columns each fixture has in the text table", async () => {
    vi.stubGlobal("fetch", captureFetch([jsonResponse([FIXTURE])]).fetch);

    await runCommand(testFixtureListCommand, { rawArgs: ["--format", "text"] });

    expect(process.exitCode).toBeUndefined();
    expect(stdout).toBe(
      [
        "┌────┬───────────────────────┬───────────────────┬─────────┐",
        "│ ID │ Entity ID             │ Name              │ Columns │",
        "├────┼───────────────────────┼───────────────────┼─────────┤",
        "│ 2  │ eF2BAE3c8h6zQrp3wMNOq │ three paid orders │ 2       │",
        "└────┴───────────────────────┴───────────────────┴─────────┘",
        "",
      ].join("\n"),
    );
  });
});
