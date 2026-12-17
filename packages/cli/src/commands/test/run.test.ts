import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { runCommand } from "citty";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { DataTestAdhocRun } from "@metabase/client/domain/data-test";
import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchCapture,
  type FetchScript,
  jsonResponse,
  routeMissingResponse,
} from "@metabase/client/testing/fetch-capture";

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
import { runProcess } from "../../runtime/process";
import runTestCommand from "./run";

const TARGET = { url: "https://mb.example.com", apiKey: "secret-key" };
const TOKEN = { "transforms-testing": true, serialization: true };
const ENTITY_FILE_PATTERNS = ["collections/**/*.yaml", "databases/**/*.yaml"];
const PATTERNS_URL = `${TARGET.url}/api/setting/serialization-entity-files`;
const ADHOC_URL = `${TARGET.url}/api/ee/data-test-run/adhoc`;
const TEST_FILE = "collections/main/transforms/people_summary/no_null_ids.yaml";
const OTHER_TEST_FILE = "collections/main/transforms/people_summary/reads_orders.yaml";
const SUBJECT = { entity_id: "aB3dE5fG7hI9jK1lM3nO5", from: "archive" } as const;

const PASSED_TEST = {
  test_type: "transform",
  entity_id: "Hh0bP0rS6Vm2aKZr3wqmQ",
  name: "no null ids",
  file: TEST_FILE,
  subject: SUBJECT,
  status: "passed",
  result: {
    status: "passed",
    expectations: [{ name: "no null ids", type: "empty", status: "passed" }],
    tables: { mb_test_3f2a: "public.people" },
  },
} as const;

const REFUSED_TEST = {
  test_type: "transform",
  entity_id: "Zz9yX8wV7uT6sR5qP4oN3",
  name: "reads orders",
  file: OTHER_TEST_FILE,
  subject: { ...SUBJECT, from: "instance" },
  status: "refused",
  error: {
    error_code: "transform-test.missing-inputs",
    message: "The query under test reads tables with no test input: public.orders",
  },
} as const;

const PASSED_RUN = { status: "passed", results: [PASSED_TEST] } as const;
const FAILED_RUN = { status: "failed", results: [PASSED_TEST, REFUSED_TEST] } as const;

const ErrorOutput = z.object({ error: z.object({ message: z.string() }) }).loose();

function errorMessageOf(stderr: string): string {
  const lines = stderr.trimEnd().split("\n");
  return parseJson(lines.at(-1) ?? "", ErrorOutput).error.message;
}

async function archivedPaths(archive: Uint8Array): Promise<string[]> {
  const { stdout } = await runProcess("tar", ["-tzf", "-"], { stdin: archive });
  return stdout.trim().split("\n").toSorted();
}

interface Served {
  capture: FetchCapture;
  uploads: Uint8Array[];
}

describe("test run command on entity files", () => {
  let home: TempConfigHome;
  let repo: string;
  let previousDir: string;
  let previousExitCode: typeof process.exitCode;
  let stdout: string;
  let stderr: string;

  function put(path: string, text: string): void {
    const file = join(repo, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
  }

  function serve(script: FetchScript): Served {
    const capture = captureFetch(script);
    const uploads: Uint8Array[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const file = init?.body instanceof FormData ? init.body.get("file") : null;
      if (file instanceof Blob) {
        uploads.push(new Uint8Array(await file.arrayBuffer()));
      }
      return capture.fetch(input, init);
    };
    vi.stubGlobal("fetch", fetchImpl);
    return { capture, uploads };
  }

  async function seedServer(major: number): Promise<void> {
    await seedProbedProfile("default", probeAt(major, TOKEN), TARGET);
  }

  beforeEach(async () => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    for (const name of ["URL", "API_KEY", "PROFILE"]) {
      vi.stubEnv(`MB_${name}`, undefined);
      vi.stubEnv(`METABASE_${name}`, undefined);
    }
    await seedServer(67);
    repo = mkdtempSync(join(tmpdir(), "mb-test-run-repo-"));
    previousDir = process.cwd();
    process.chdir(repo);
    previousExitCode = process.exitCode;
    process.exitCode = 0;
    stdout = "";
    stderr = "";
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
    put(TEST_FILE, "name: no null ids\n");
    put("collections/main/transforms/people_summary.yaml", "name: people summary\n");
    put("collections/main/notes.md", "notes\n");
    put("databases/shop/shop.yaml", "name: Shop\n");
  });

  afterEach(() => {
    process.chdir(previousDir);
    rmSync(repo, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    home.cleanup();
    process.exitCode = previousExitCode;
  });

  it("sends the entity files of the folder as one archive and prints the run", async () => {
    const { capture, uploads } = serve([
      jsonResponse(ENTITY_FILE_PATTERNS),
      jsonResponse(PASSED_RUN),
    ]);

    await runCommand(runTestCommand, { rawArgs: ["--folder", "collections", "--json"] });

    expect(process.exitCode).toBe(0);
    expect(capture.calls.map(({ url, method }) => ({ url, method }))).toEqual([
      { url: PATTERNS_URL, method: "GET" },
      { url: ADHOC_URL, method: "POST" },
    ]);
    const [upload] = uploads;
    assert(upload !== undefined, "expected the run to upload an archive");
    expect(await archivedPaths(upload)).toEqual([
      "collections/main/transforms/people_summary.yaml",
      TEST_FILE,
    ]);
    expect(parseJson(stdout, DataTestAdhocRun)).toEqual(PASSED_RUN);
  });

  it("prints a passing run as text and exits 0", async () => {
    serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

    await runCommand(runTestCommand, { rawArgs: ["--folder", "collections", "--format", "text"] });

    expect(process.exitCode).toBe(0);
    expect(stdout).toBe(
      `1 test in the entity files sent passed.\n  transform test "no null ids" (${TEST_FILE}) passed 1 expectation.\n`,
    );
  });

  it("lists each test with its file, and exits 1 when one does not pass", async () => {
    serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(FAILED_RUN)]);

    await runCommand(runTestCommand, { rawArgs: ["--folder", ".", "--format", "text"] });

    expect(process.exitCode).toBe(1);
    expect(stdout).toBe(
      [
        "1 of 2 tests in the entity files sent did not pass.",
        `  transform test "no null ids" (${TEST_FILE}) passed 1 expectation.`,
        `  transform test "reads orders" (${OTHER_TEST_FILE}, against the instance's entity) refused: The query under test reads tables with no test input: public.orders`,
        "",
      ].join("\n"),
    );
    expect(stderr).toContain("1 of 2 tests in the entity files sent did not pass.");
  });

  it("exits 1 when the files sent hold no test, which the server passes", async () => {
    serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse({ status: "passed", results: [] })]);

    await runCommand(runTestCommand, { rawArgs: ["--file", "databases/shop/shop.yaml", "--json"] });

    expect(process.exitCode).toBe(1);
    expect(errorMessageOf(stderr)).toBe("No test ran: the entity files sent hold no test.");
  });

  it("names the feature Metabase 66 lacks when it has no route for the run", async () => {
    await seedServer(66);
    serve([
      jsonResponse(ENTITY_FILE_PATTERNS),
      routeMissingResponse(),
      jsonResponse({ version: { tag: "v1.66.0" }, "token-features": TOKEN }),
    ]);

    await runCommand(runTestCommand, { rawArgs: ["--folder", "collections", "--json"] });

    expect(process.exitCode).toBe(2);
    expect(errorMessageOf(stderr)).toBe(
      "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.\nOr install an `@metabase/cli` release that targets this server.",
    );
  });

  it("refuses --id beside --folder, before it reaches Metabase", async () => {
    const { capture } = serve([]);

    await runCommand(runTestCommand, {
      rawArgs: ["--id", "transform-test:7", "--folder", "collections", "--json"],
    });

    expect(process.exitCode).toBe(2);
    expect(errorMessageOf(stderr)).toBe(
      "pass --id for a saved test, or --folder and --file for the tests in entity files, not both",
    );
    expect(capture.calls).toEqual([]);
  });

  it("refuses a run that names neither a test nor files, before it reaches Metabase", async () => {
    const { capture } = serve([]);

    await runCommand(runTestCommand, { rawArgs: ["--json"] });

    expect(process.exitCode).toBe(2);
    expect(errorMessageOf(stderr)).toBe(
      "pass --id for a saved test, or --folder or --file for the tests in entity files",
    );
    expect(capture.calls).toEqual([]);
  });
});
