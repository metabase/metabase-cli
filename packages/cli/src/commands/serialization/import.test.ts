import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LintReport, LintResult } from "@metabase/client/domain/lint";
import { HttpError } from "@metabase/client/http/errors";
import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchCapture,
  type FetchScript,
  jsonResponse,
  textResponse,
} from "@metabase/client/testing/fetch-capture";
import { CapabilityError } from "@metabase/client/version/capability-error";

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
import importCommand, {
  SerializationImportResult,
  splitLintErrors,
  unlessServerLacks,
} from "./import";

const TOO_OLD = new CapabilityError({
  reason: "version-too-old",
  detail: "the lint report",
  feature: "lintReport",
  since: 66,
  tokenFeature: "dependencies",
  serverVersion: "v1.65.0",
});

const FORBIDDEN = new HttpError({
  status: 403,
  statusText: "Forbidden",
  method: "POST",
  url: "https://m.example.com/api/ee/lint",
  responseHeaders: { "content-type": "text/plain" },
  rawBody: "You don't have permissions to do that.",
});

let stderr = "";

beforeEach(() => {
  stderr = "";
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("unlessServerLacks", () => {
  it("skips a step the server lacks, saying why on stderr", async () => {
    const report = await unlessServerLacks("lint", () => Promise.reject(TOO_OLD));

    expect(report).toBeNull();
    expect(stderr).toBe(`Skipped lint: ${TOO_OLD.message}\n`);
  });

  it("rethrows a refusal the server gives for another reason", async () => {
    await expect(unlessServerLacks("lint", () => Promise.reject(FORBIDDEN))).rejects.toBe(
      FORBIDDEN,
    );
    expect(stderr).toBe("");
  });
});

// A cause is a card or a table: Metabase traces a query's error to nothing else, and a table cause
// carries no entity id.
function lintResult(entityId: string, ruleId: string, causeEntityId: string | null): LintResult {
  const cause =
    causeEntityId === null ? null : { type: "card", id: 1, entity_id: causeEntityId, name: "c" };
  return { rule_id: ruleId, entity_id: entityId, message: "m", detail: null, cause };
}

describe("splitLintErrors", () => {
  const IMPORTED_CARD = "importedCard000000001";
  const OTHER_CARD = "otherCard000000000001";
  const IMPORTED_MODEL = "importedModel00000001";

  const REPORT: LintReport = {
    status: "failed",
    summary: { errors: 3, warnings: 1, entities: 3 },
    entities: {},
    rules: {
      "missing-column": { severity: "error", description: "d" },
      "unused-card": { severity: "warning", description: "d" },
    },
    results: [
      lintResult(IMPORTED_CARD, "missing-column", null),
      lintResult(OTHER_CARD, "missing-column", IMPORTED_MODEL),
      lintResult(OTHER_CARD, "missing-column", null),
      lintResult(IMPORTED_CARD, "unused-card", null),
    ],
  };

  it("counts an error as the import's when it holds the entity or the cause, and the rest apart", () => {
    const imported = { kind: "read", entityIds: new Set([IMPORTED_CARD, IMPORTED_MODEL]) } as const;

    expect(splitLintErrors(REPORT, imported)).toEqual({ from_import: 2, elsewhere: 1 });
  });

  it("counts every error as the import's when a file's entity id couldn't be read", () => {
    const imported = { kind: "unread", files: ["collections/main/card.yaml"] } as const;

    expect(splitLintErrors(REPORT, imported)).toEqual({ from_import: 3, elsewhere: 0 });
  });
});

function card(entityId: string, description: string): string {
  return `name: ${entityId}\nentity_id: ${entityId}\ndescription: ${description}\nserdes/meta:\n- model: Card\n`;
}

function instanceLint(results: LintResult[]): LintReport {
  return {
    status: results.length === 0 ? "passed" : "failed",
    summary: { errors: results.length, warnings: 0, entities: 3 },
    entities: {},
    rules: { "missing-column": { severity: "error", description: "d" } },
    results,
  };
}

describe("serialization import command", () => {
  const TARGET = { url: "https://mb.example.com", apiKey: "secret-key" };
  const PATTERNS_URL = `${TARGET.url}/api/setting/serialization-entity-files`;
  const LINT_URL = `${TARGET.url}/api/ee/serialization/lint`;
  const FILE_CARD = "fileCard0000000000001";
  const FILE_MODEL = "fileModel000000000001";
  const OTHER_CARD = "otherCard000000000001";
  const PASSED_CHECK = {
    status: "passed",
    summary: { errors: 0, warnings: 0, files: 2 },
    rules: {},
    results: [],
  };
  let home: TempConfigHome;
  let repo: string;
  let previousDir: string;
  let previousExitCode: typeof process.exitCode;
  let stdout: string;

  function put(path: string, text: string): void {
    const file = join(repo, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
  }

  function serve(script: FetchScript): FetchCapture {
    const capture = captureFetch(script);
    vi.stubGlobal("fetch", capture.fetch);
    return capture;
  }

  async function importWith(results: LintResult[]): Promise<SerializationImportResult> {
    serve([
      jsonResponse(["collections/**/*.yaml"]),
      jsonResponse(PASSED_CHECK),
      textResponse("imported"),
      jsonResponse(instanceLint(results)),
    ]);
    await runCommand(importCommand, { rawArgs: ["--folder", "collections", "--json"] });
    return parseJson(stdout, SerializationImportResult);
  }

  beforeEach(async () => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    for (const name of ["URL", "API_KEY", "PROFILE"]) {
      vi.stubEnv(`MB_${name}`, undefined);
      vi.stubEnv(`METABASE_${name}`, undefined);
    }
    await seedProbedProfile(
      "default",
      probeAt(67, { serialization: true, dependencies: true }),
      TARGET,
    );
    repo = mkdtempSync(join(tmpdir(), "mb-serialization-import-repo-"));
    put("collections/main/file_card.yaml", card(FILE_CARD, "a card"));
    put("collections/main/file_model.yaml", card(FILE_MODEL, "a model"));
    previousDir = process.cwd();
    process.chdir(repo);
    previousExitCode = process.exitCode;
    process.exitCode = 0;
    stdout = "";
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    process.chdir(previousDir);
    rmSync(repo, { recursive: true, force: true });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    home.cleanup();
    process.exitCode = previousExitCode;
  });

  it("leaves a file that doesn't read as YAML to the server's lint, which refuses the files", async () => {
    const broken = "collections/main/broken.yaml";
    put(broken, "name: [unclosed\n");
    const refusal = {
      status: "failed",
      summary: { errors: 1, warnings: 0, files: 3 },
      rules: { "read-error": { severity: "error", description: "d" } },
      results: [
        {
          rule_id: "read-error",
          file: broken,
          message: `Failed to read file: ${broken}`,
          detail: null,
        },
      ],
    };
    const capture = serve([jsonResponse(["collections/**/*.yaml"]), jsonResponse(refusal)]);

    await runCommand(importCommand, { rawArgs: ["--folder", "collections", "--json"] });

    expect({
      exitCode: process.exitCode,
      result: parseJson(stdout, SerializationImportResult),
      urls: capture.calls.map((call) => call.url),
    }).toEqual({
      exitCode: 1,
      result: { serialization_lint: refusal, imported: false, lint: null, lint_errors: null },
      urls: [PATTERNS_URL, LINT_URL],
    });
    expect(stderr).toContain("serialization lint failed: 1 error; nothing was imported");
  });

  it("counts every instance lint error as the import's when it can't read a file's entity id, naming the file", async () => {
    put("collections/main/file_card.yaml", card(FILE_CARD, "a\u2028card"));

    const result = await importWith([lintResult(FILE_CARD, "missing-column", null)]);

    expect({
      exitCode: process.exitCode,
      imported: result.imported,
      lintErrors: result.lint_errors,
    }).toEqual({
      exitCode: 1,
      imported: true,
      lintErrors: { from_import: 1, elsewhere: 0 },
    });
    expect(stderr).toContain(
      "collections/main/file_card.yaml: mb can't read its entity id, so every error in the instance's lint counts as this import's",
    );
  });

  it("doesn't name a file it can't read when the instance's lint has no error", async () => {
    put("collections/main/file_card.yaml", card(FILE_CARD, "a\u2028card"));

    const result = await importWith([]);

    expect({ exitCode: process.exitCode, lintErrors: result.lint_errors }).toEqual({
      exitCode: 0,
      lintErrors: { from_import: 0, elsewhere: 0 },
    });
    expect(stderr).not.toContain("mb can't read");
  });

  const TABLE_FILE = "databases/shop/tables/orders/orders.yaml";

  async function importWithTable(
    description: string,
    results: LintResult[],
  ): Promise<SerializationImportResult> {
    put(
      TABLE_FILE,
      `name: orders\ndescription: ${description}\nserdes/meta:\n- model: Database\n  id: shop\n- model: Table\n  id: orders\n`,
    );
    serve([
      jsonResponse(["collections/**/*.yaml", "databases/**/*.yaml"]),
      jsonResponse(PASSED_CHECK),
      textResponse("imported"),
      jsonResponse(instanceLint(results)),
    ]);
    await runCommand(importCommand, {
      rawArgs: ["--folder", "collections", "--folder", "databases", "--json"],
    });
    return parseJson(stdout, SerializationImportResult);
  }

  it("imports a table's file, which has no entity id, and counts another card's error elsewhere", async () => {
    const result = await importWithTable("a table", [
      lintResult(OTHER_CARD, "missing-column", null),
    ]);

    expect({
      exitCode: process.exitCode,
      imported: result.imported,
      lintErrors: result.lint_errors,
    }).toEqual({
      exitCode: 0,
      imported: true,
      lintErrors: { from_import: 0, elsewhere: 1 },
    });
  });

  it("counts every error as the import's when the file it can't read is at a table's path", async () => {
    const result = await importWithTable("a\u2028table", [
      lintResult(OTHER_CARD, "missing-column", null),
    ]);

    expect({
      exitCode: process.exitCode,
      imported: result.imported,
      lintErrors: result.lint_errors,
    }).toEqual({
      exitCode: 1,
      imported: true,
      lintErrors: { from_import: 1, elsewhere: 0 },
    });
    expect(stderr).toContain(
      `${TABLE_FILE}: mb can't read its entity id, so every error in the instance's lint counts as this import's`,
    );
  });

  it("leaves lint_errors null, as lint, when the server can't lint the instance", async () => {
    serve([
      jsonResponse(["collections/**/*.yaml"]),
      jsonResponse(PASSED_CHECK),
      textResponse("imported"),
      new Response("", { status: 404 }),
    ]);

    await runCommand(importCommand, { rawArgs: ["--folder", "collections", "--json"] });

    const result = parseJson(stdout, SerializationImportResult);
    expect(stderr).toContain("Skipped lint:");
    expect({
      exitCode: process.exitCode,
      imported: result.imported,
      lint: result.lint,
      lintErrors: result.lint_errors,
    }).toEqual({ exitCode: 0, imported: true, lint: null, lintErrors: null });
  });

  it("says in text how many lint errors are this import's and how many are elsewhere", async () => {
    serve([
      jsonResponse(["collections/**/*.yaml"]),
      jsonResponse(PASSED_CHECK),
      textResponse("imported"),
      jsonResponse({
        ...instanceLint([
          lintResult(FILE_CARD, "missing-column", null),
          lintResult(OTHER_CARD, "missing-column", null),
          lintResult(OTHER_CARD, "missing-column", null),
        ]),
        entities: {
          [FILE_CARD]: { id: 1, type: "card", data: { name: "a card", collection_id: null } },
          [OTHER_CARD]: { id: 2, type: "card", data: { name: "other", collection_id: null } },
        },
      }),
    ]);

    await runCommand(importCommand, {
      rawArgs: ["--folder", "collections", "--format", "text"],
    });

    expect(stdout).toContain(
      "1 error from this import; 2 errors elsewhere. Errors elsewhere don't fail the import.",
    );
  });

  it("exits 0 when the instance's lint errors are all on other entities", async () => {
    const result = await importWith([lintResult(OTHER_CARD, "missing-column", null)]);

    expect({ exitCode: process.exitCode, lintErrors: result.lint_errors }).toEqual({
      exitCode: 0,
      lintErrors: { from_import: 0, elsewhere: 1 },
    });
  });

  it("exits 1 on a lint error on an entity the files hold", async () => {
    const result = await importWith([lintResult(FILE_CARD, "missing-column", null)]);

    expect({ exitCode: process.exitCode, lintErrors: result.lint_errors }).toEqual({
      exitCode: 1,
      lintErrors: { from_import: 1, elsewhere: 0 },
    });
  });

  it("exits 1 on a lint error caused by a card the files hold", async () => {
    const result = await importWith([lintResult(OTHER_CARD, "missing-column", FILE_MODEL)]);

    expect({ exitCode: process.exitCode, lintErrors: result.lint_errors }).toEqual({
      exitCode: 1,
      lintErrors: { from_import: 1, elsewhere: 0 },
    });
  });
});
