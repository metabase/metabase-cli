import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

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
import { archiveFiles } from "../../runtime/entity-files";
import normalizeCommand, { NormalizeResult } from "./normalize";

const TARGET = { url: "https://mb.example.com", apiKey: "secret-key" };
const SERIALIZATION_TOKEN = { serialization: true };
const ENTITY_FILE_PATTERNS = ["collections/**/*.yaml", "data_apps/**/data_app.yaml"];
const PATTERNS_URL = `${TARGET.url}/api/setting/serialization-entity-files`;
const NORMALIZE_URL = `${TARGET.url}/api/ee/serialization/normalize`;
// Metabase answers with the archive's files under one top-level folder of its own naming.
const ANSWER_FOLDER = "a1b2c3";

const COLLECTION = "name: Sales\nserdes/meta:\n- model: Collection\n";
const HAND_WRITTEN_QUESTION =
  "name: Big orders\nundeclared: dropped\nserdes/meta:\n- model: Card\n";
const NORMALIZED_QUESTION = "name: Big orders\nserdes/meta:\n- model: Card\n";

const ErrorOutput = z
  .object({ error: z.object({ message: z.string(), code: z.string().optional() }) })
  .loose();

function errorOf(stderr: string): z.infer<typeof ErrorOutput>["error"] {
  const lines = stderr.trimEnd().split("\n");
  return parseJson(lines.at(-1) ?? "", ErrorOutput).error;
}

function errorMessageOf(stderr: string): string {
  return errorOf(stderr).message;
}

describe("serialization normalize command", () => {
  let home: TempConfigHome;
  let repo: string;
  let server: string;
  let previousDir: string;
  let previousExitCode: typeof process.exitCode;
  let stdout: string;
  let stderr: string;
  const never = new AbortController().signal;

  function put(dir: string, path: string, text: string): void {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
  }

  function read(path: string): string {
    return readFileSync(join(repo, path), "utf8");
  }

  // The archive Metabase answers, with `files` under its own top-level folder.
  async function answerArchive(files: Record<string, string>): Promise<Response> {
    const paths = Object.entries(files).map(([path, text]) => {
      put(server, join(ANSWER_FOLDER, path), text);
      return `${ANSWER_FOLDER}/${path}`;
    });
    const archive = await archiveFiles(server, paths, never);
    return new Response(archive, { status: 200, headers: { "content-type": "application/gzip" } });
  }

  function serve(script: FetchScript): FetchCapture {
    const capture = captureFetch(script);
    vi.stubGlobal("fetch", capture.fetch);
    return capture;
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
    server = mkdtempSync(join(tmpdir(), "mb-serialization-server-"));
    put(repo, "collections/sales.yaml", COLLECTION);
    put(repo, "collections/sales/big_orders.yaml", HAND_WRITTEN_QUESTION);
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
    rmSync(server, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    home.cleanup();
    process.exitCode = previousExitCode;
  });

  it("rewrites the entity files whose content Metabase changed, and lists them", async () => {
    const capture = serve([
      jsonResponse(ENTITY_FILE_PATTERNS),
      await answerArchive({
        "collections/sales.yaml": COLLECTION,
        "collections/sales/big_orders.yaml": NORMALIZED_QUESTION,
      }),
    ]);

    await runCommand(normalizeCommand, { rawArgs: ["--folder", "collections", "--json"] });

    expect(process.exitCode).toBe(0);
    expect(parseJson(stdout, NormalizeResult)).toEqual({
      status: "passed",
      files: 2,
      rewritten: ["collections/sales/big_orders.yaml"],
      reason: null,
    });
    expect([read("collections/sales.yaml"), read("collections/sales/big_orders.yaml")]).toEqual([
      COLLECTION,
      NORMALIZED_QUESTION,
    ]);
    expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL, NORMALIZE_URL]);
  });

  it("rewrites nothing and prints Metabase's reason when it refuses the files", async () => {
    serve([
      jsonResponse(ENTITY_FILE_PATTERNS),
      new Response("Failed to read file: collections/sales/big_orders.yaml", {
        status: 422,
        headers: { "content-type": "text/plain" },
      }),
    ]);

    await runCommand(normalizeCommand, {
      rawArgs: ["--folder", "collections", "--format", "text"],
    });

    expect(process.exitCode).toBe(1);
    expect(stdout).toBe(
      "✗ Failed to read file: collections/sales/big_orders.yaml\nFAILED  2 entity files sent, none rewritten\n",
    );
    expect(stderr).toContain(
      "serialization normalize failed: Metabase refused the entity files, so none was rewritten",
    );
    expect(read("collections/sales/big_orders.yaml")).toBe(HAND_WRITTEN_QUESTION);
  });

  it("refuses a file that names no model before sending anything, naming it and what it lacks", async () => {
    put(
      repo,
      "collections/sales/no_model.yaml",
      "name: no model\nentity_id: hHANqYdmW2ngJPM1S59z9\n",
    );
    const capture = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

    await runCommand(normalizeCommand, { rawArgs: ["--folder", "collections", "--json"] });

    expect(process.exitCode).toBe(1);
    expect(parseJson(stdout, NormalizeResult)).toEqual({
      status: "failed",
      files: 0,
      rewritten: [],
      reason:
        "collections/sales/no_model.yaml: no `serdes/meta` naming the file's model, such as `serdes/meta: [{model: Transform}]`",
    });
    expect(stderr).toContain(
      "serialization normalize failed: a file names no model, so none was sent",
    );
    expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
  });

  it("says it sent no files when it refuses them before sending", async () => {
    put(repo, "collections/sales/no_model.yaml", "name: no model\n");
    const capture = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

    await runCommand(normalizeCommand, {
      rawArgs: ["--folder", "collections", "--format", "text"],
    });

    expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    expect(stdout).toContain("FAILED  0 entity files sent, none rewritten");
  });

  it("says Metabase is too old when it doesn't report which files are entity files", async () => {
    const capture = serve([
      jsonResponse({ message: "Unknown setting: :serialization-entity-files" }, 400),
    ]);

    await runCommand(normalizeCommand, { rawArgs: ["--folder", "collections", "--json"] });

    expect(process.exitCode).toBe(2);
    expect(errorMessageOf(stderr)).toBe(
      "this Metabase doesn't report which files are entity files (the serialization-entity-files setting): it is too old for the mb serialization commands that send entity files, or not an enterprise build",
    );
    expect(errorOf(stderr).code).toBe("server.feature-missing");
    expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
  });

  it("exits 0 over --max-bytes once it has rewritten files, marking the output cut", async () => {
    serve([
      jsonResponse(ENTITY_FILE_PATTERNS),
      await answerArchive({
        "collections/sales.yaml": COLLECTION,
        "collections/sales/big_orders.yaml": NORMALIZED_QUESTION,
      }),
    ]);

    await runCommand(normalizeCommand, {
      rawArgs: ["--folder", "collections", "--json", "--max-bytes", "40"],
    });

    expect(process.exitCode).toBe(0);
    expect(read("collections/sales/big_orders.yaml")).toBe(NORMALIZED_QUESTION);
    expect(stdout).toContain("truncated");
  });

  it.skipIf(process.getuid?.() === 0)(
    "reports the files it rewrote before a file it couldn't write, and fails",
    async () => {
      put(repo, "collections/sales/all_orders.yaml", HAND_WRITTEN_QUESTION);
      chmodSync(join(repo, "collections/sales/big_orders.yaml"), 0o444);
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        await answerArchive({
          "collections/sales.yaml": COLLECTION,
          "collections/sales/all_orders.yaml": NORMALIZED_QUESTION,
          "collections/sales/big_orders.yaml": NORMALIZED_QUESTION,
        }),
      ]);

      await runCommand(normalizeCommand, { rawArgs: ["--folder", "collections", "--json"] });

      expect(process.exitCode).toBe(1);
      expect(parseJson(stdout, NormalizeResult)).toMatchObject({
        status: "failed",
        files: 3,
        rewritten: ["collections/sales/all_orders.yaml"],
      });
      expect(parseJson(stdout, NormalizeResult).reason).toContain(
        "could not write collections/sales/big_orders.yaml",
      );
      expect(read("collections/sales/all_orders.yaml")).toBe(NORMALIZED_QUESTION);
      expect(read("collections/sales/big_orders.yaml")).toBe(HAND_WRITTEN_QUESTION);
    },
  );

  it("leaves a file someone changed while Metabase normalized it, and fails", async () => {
    const edited = `${HAND_WRITTEN_QUESTION}# edited while normalize waited\n`;
    serve([
      jsonResponse(ENTITY_FILE_PATTERNS),
      async () => {
        put(repo, "collections/sales/big_orders.yaml", edited);
        return answerArchive({
          "collections/sales.yaml": COLLECTION,
          "collections/sales/big_orders.yaml": NORMALIZED_QUESTION,
        });
      },
    ]);

    await runCommand(normalizeCommand, { rawArgs: ["--folder", "collections", "--json"] });

    expect(process.exitCode).toBe(1);
    expect(parseJson(stdout, NormalizeResult)).toMatchObject({ status: "failed", rewritten: [] });
    expect(parseJson(stdout, NormalizeResult).reason).toContain(
      "collections/sales/big_orders.yaml changed while normalize ran",
    );
    expect(read("collections/sales/big_orders.yaml")).toBe(edited);
  });

  it("refuses an empty --folder rather than sending the whole repository", async () => {
    const capture = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

    await runCommand(normalizeCommand, { rawArgs: ["--folder=", "--json"] });

    expect(process.exitCode).toBe(2);
    expect(errorMessageOf(stderr)).toBe(
      "--folder needs a path, from the root of the repository (`.` for all of it)",
    );
    expect(read("collections/sales/big_orders.yaml")).toBe(HAND_WRITTEN_QUESTION);
    expect(capture.calls).toEqual([]);
  });
});
