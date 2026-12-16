import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { runCommand } from "citty";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { SerializationLintReport } from "@metabase/client/domain/serialization";
import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchCapture,
  type FetchScript,
  jsonResponse,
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
import lintCommand from "./lint";

const TARGET = { url: "https://mb.example.com", apiKey: "secret-key" };
const SERIALIZATION_TOKEN = { serialization: true };
const ENTITY_FILE_PATTERNS = [
  "collections/**/*.yaml",
  "data_apps/**/data_app.yaml",
  "databases/**/*.yaml",
];
const PATTERNS_URL = `${TARGET.url}/api/setting/serialization-entity-files`;
const LINT_URL = `${TARGET.url}/api/ee/serialization/lint`;
const PASSED_REPORT: SerializationLintReport = {
  status: "passed",
  summary: { errors: 0, warnings: 0, files: 4 },
  rules: {},
  results: [],
};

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

describe("serialization lint command", () => {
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

  beforeEach(async () => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    for (const name of ["URL", "API_KEY", "PROFILE"]) {
      vi.stubEnv(`MB_${name}`, undefined);
      vi.stubEnv(`METABASE_${name}`, undefined);
    }
    await seedProbedProfile("default", probeAt(67, SERIALIZATION_TOKEN), TARGET);
    repo = mkdtempSync(join(tmpdir(), "mb-serialization-repo-"));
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

  it("sends the entity files of each folder and file named, and prints the report", async () => {
    put("collections/sales.yaml", "name: Sales\n");
    put("collections/sales/big_orders.yaml", "name: Big orders\n");
    put("collections/sales/notes.md", "notes\n");
    put("databases/shop/shop.yaml", "name: Shop\n");
    put("data_apps/sales/data_app.yaml", "name: sales\n");
    put("data_apps/sales/src/config.yaml", "a: 1\n");
    const { capture, uploads } = serve([
      jsonResponse(ENTITY_FILE_PATTERNS),
      jsonResponse(PASSED_REPORT),
    ]);

    await runCommand(lintCommand, {
      rawArgs: [
        "--directory",
        "collections",
        "--file",
        "data_apps/sales/data_app.yaml",
        "--directory",
        "databases",
        "--json",
      ],
    });

    expect(process.exitCode).toBe(0);
    expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL, LINT_URL]);
    const [upload] = uploads;
    assert(upload !== undefined, "expected the lint request to upload an archive");
    expect(await archivedPaths(upload)).toEqual([
      "collections/sales.yaml",
      "collections/sales/big_orders.yaml",
      "data_apps/sales/data_app.yaml",
      "databases/shop/shop.yaml",
    ]);
    expect(parseJson(stdout, SerializationLintReport)).toEqual(PASSED_REPORT);
  });

  it("refuses a run that names no folder or file, before it reaches Metabase", async () => {
    const { capture } = serve([]);

    await runCommand(lintCommand, { rawArgs: ["--json"] });

    expect(process.exitCode).toBe(2);
    expect(errorMessageOf(stderr)).toBe(
      "name the entity files to send with --directory <dir> or --file <file>, from the root of the repository",
    );
    expect(capture.calls).toEqual([]);
  });

  it("refuses a path given as an argument rather than a flag", async () => {
    const { capture } = serve([]);

    await runCommand(lintCommand, { rawArgs: ["collections", "--json"] });

    expect(process.exitCode).toBe(2);
    expect(errorMessageOf(stderr)).toBe(
      'unexpected argument: "collections" (this command takes no positional arguments)',
    );
    expect(capture.calls).toEqual([]);
  });
});
