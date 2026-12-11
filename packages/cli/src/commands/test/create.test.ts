import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import testCreateCommand from "./create";

const TESTS_URL = "https://mb.example.com/api/ee/transform-test";

const BODY = {
  name: "orders keep every row",
  inputs: [
    {
      table: { schema: "public", name: "orders" },
      format: "fixture",
      fixture_id: "Xk3bJ0p9aLrTex8Gq1V2n",
    },
  ],
  expectations: [{ type: "empty", name: "no nulls", sql: "SELECT * FROM out WHERE id IS NULL" }],
};

function savedTest(id: number, description: string | null): unknown {
  return {
    ...BODY,
    id,
    description,
    entity_id: "abcdefghijklmnopqrstu",
    transform_id: 7,
    creator_id: 1,
    now: null,
    created_at: "2026-12-10T00:00:00Z",
    updated_at: "2026-12-10T00:00:00Z",
  };
}

describe("test create command", () => {
  let home: TempConfigHome;
  let stdout: string;
  let stderr: string;
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    stdout = "";
    stderr = "";
    process.env["MB_URL"] = "https://mb.example.com";
    process.env["MB_API_KEY"] = "mb_create_test_key";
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  function create(extra: string[] = []): Promise<unknown> {
    const rawArgs = ["--id", "transform:7", "--body", JSON.stringify(BODY), "--json", ...extra];
    return runCommand(testCreateCommand, { rawArgs });
  }

  it("creates a test whose input names a saved test fixture", async () => {
    const capture = captureFetch([jsonResponse(savedTest(40, null))]);
    vi.stubGlobal("fetch", capture.fetch);

    await create();

    expect(process.exitCode).toBeUndefined();
    expect(capture.calls.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
      { method: "POST", url: TESTS_URL, body: JSON.stringify({ ...BODY, transform_id: 7 }) },
    ]);
    expect(parseJson(stdout, z.unknown())).toEqual({
      id: 40,
      name: "orders keep every row",
      description: null,
      now: null,
    });
  });

  it("confirms a saved test whose answer is over --max-bytes, keeping its id, and exits 0", async () => {
    const description = "d".repeat(300);
    const capture = captureFetch([jsonResponse(savedTest(41, description))]);
    vi.stubGlobal("fetch", capture.fetch);

    await create(["--max-bytes", "200"]);

    const answerBytes = Buffer.byteLength(
      JSON.stringify({ id: 41, name: BODY.name, description, now: null }) + "\n",
    );
    expect(process.exitCode).toBeUndefined();
    expect(parseJson(stdout, z.unknown())).toEqual({
      id: 41,
      name: "orders keep every row",
      now: null,
      truncated: { reason: "max_bytes", bytes: answerBytes, omitted: ["description"] },
    });
    expect(stderr).toBe(
      `Saved. The response is ${answerBytes} bytes, over the 200-byte --max-bytes cap, so the output leaves out description; read the saved record back with its get command, narrowed with --fields or under a larger --max-bytes (0 prints it whole)\n`,
    );
  });
});
