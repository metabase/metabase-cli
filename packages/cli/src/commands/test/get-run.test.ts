import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

const { default: getRunCommand, RESULT_OVERSIZE_HINT } = await import("./get-run");

const RUN = {
  id: 31,
  test_type: "card",
  test_id: 34,
  status: "error",
  start_time: "2026-01-01T00:00:00Z",
  end_time: "2026-01-01T00:00:01Z",
  initiated_by: 7,
  can_read_result: true,
  last_heartbeat: "2026-01-01T00:00:00Z",
  result: { message: "boom", "error-code": "card-test.query-failed" },
};

describe("test get-run", () => {
  let home: TempConfigHome;
  let stdout: string;
  let stderr: string;
  let paths: string[];
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    stdout = "";
    stderr = "";
    paths = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      paths.push(new URL(input instanceof Request ? input.url : input).pathname);
      return jsonResponse(RUN);
    });
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  async function getRun(id: string, ...flags: string[]): Promise<void> {
    const connection = ["--url", "https://mb.example.com", "--api-key", "mb_fake"];
    await runCommand(getRunCommand, { rawArgs: [id, ...connection, ...flags] });
  }

  it("prints the run as text with the stored result summarized", async () => {
    await getRun("31", "--format", "text");

    expect(paths).toEqual(["/api/ee/data-test-run/31"]);
    expect(stdout).toBe(
      [
        "ID       31",
        "Test     card-test:34",
        "Status   error",
        "Started  2026-01-01T00:00:00Z",
        "Ended    2026-01-01T00:00:01Z",
        "Result   boom (card-test.query-failed)",
        "",
      ].join("\n"),
    );
  });

  it("refuses a run id past the exact integers without sending a request", async () => {
    await getRun("9007199254740993", "--format", "text");

    expect(process.exitCode).toBe(2);
    expect(stderr).toContain('invalid run id: "9007199254740993" (larger than 9007199254740991)');
    expect(paths).toEqual([]);
  });

  it("names the ways past the output cap when the run is over it", async () => {
    await getRun("31", "--json", "--max-bytes", "10");

    expect(process.exitCode).toBe(2);
    expect(stderr).toContain(RESULT_OVERSIZE_HINT);
    expect(stdout).toBe("");
  });
});
