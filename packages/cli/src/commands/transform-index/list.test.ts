import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseJson } from "@metabase/client/json";
import { captureFetch, jsonResponse } from "@metabase/client/testing/fetch-capture";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../../core/auth/temp-config-home";
import transformIndexListCommand, { TransformIndexListEnvelope } from "./list";

const TARGET = { url: "https://mb.example.com", apiKey: "secret-key" };
const WAREHOUSE_ERROR = "permission denied for schema analytics";

const UNREAD_WAREHOUSE_ANSWER = { data: [], warehouse_error: WAREHOUSE_ERROR };

function capture(stream: NodeJS.WriteStream): string[] {
  const chunks: string[] = [];
  vi.spyOn(stream, "write").mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  return chunks;
}

async function listOver(answer: unknown, format: string): Promise<void> {
  vi.stubGlobal("fetch", captureFetch([jsonResponse(answer)]).fetch);
  await runCommand(transformIndexListCommand, {
    rawArgs: ["--transform-id", "7", "--format", format],
  });
}

describe("transform-index list command", () => {
  let home: TempConfigHome;
  let previousExitCode: typeof process.exitCode;

  beforeEach(async () => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    for (const name of ["URL", "API_KEY", "PROFILE"]) {
      vi.stubEnv(`MB_${name}`, undefined);
      vi.stubEnv(`METABASE_${name}`, undefined);
    }
    previousExitCode = process.exitCode;
    process.exitCode = 0;
    await seedProbedProfile("default", probeAt(64), TARGET);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    home.cleanup();
    process.exitCode = previousExitCode;
  });

  it("warns in text output that the warehouse could not be read, since the table cannot say it", async () => {
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await listOver(UNREAD_WAREHOUSE_ANSWER, "text");

    expect(stdout.join("")).toBe("(no results)\n");
    expect(stderr.join("")).toBe(
      `Could not read the warehouse indexes (${WAREHOUSE_ERROR}); only the Metabase-managed requests are listed.\n`,
    );
    expect(process.exitCode).toBe(0);
  });

  it("reports an unread warehouse in the JSON envelope alone", async () => {
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await listOver(UNREAD_WAREHOUSE_ANSWER, "json");

    expect(parseJson(stdout.join(""), TransformIndexListEnvelope)).toEqual({
      data: [],
      returned: 0,
      offset: 0,
      total: 0,
      has_more: false,
      next_offset: null,
      warehouse_error: WAREHOUSE_ERROR,
    });
    expect(stderr).toEqual([]);
    expect(process.exitCode).toBe(0);
  });

  it("says nothing on stderr in text output when the warehouse was read", async () => {
    capture(process.stdout);
    const stderr = capture(process.stderr);

    await listOver({ data: [] }, "text");

    expect(stderr).toEqual([]);
    expect(process.exitCode).toBe(0);
  });
});
