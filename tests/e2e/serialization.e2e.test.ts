import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { EidTranslateResult } from "@metabase/client/domain/eid-translation";
import { parseJson } from "@metabase/client/json";

import { nanoId } from "../../packages/cli/src/commands/nano-id";
import { SerializationImportResult } from "../../packages/cli/src/commands/serialization/import";
import { readBootstrap, readBootstrapSync, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { requireSeeded, requireServer, requireServerWithout } from "./server-gate";

const LANE = "serialization › import lints the files, imports them, then lints the instance";

// `mb setting get` exits 2 for a setting the server doesn't have.
const UNKNOWN_SETTING_EXIT_CODE = 2;

// A release of a major the feature table grants may predate the serialization lint, as 66.1.1
// does. Such a server doesn't report which files are entity files, so the command refuses there.
async function reportsEntityFiles(): Promise<boolean> {
  const { baseUrl, adminApiKey } = readBootstrapSync();
  const configHome = await mkTempConfigHome();
  try {
    const result = await runCli({
      args: ["setting", "get", "serialization-entity-files", "--json"],
      configHome,
      env: { MB_URL: baseUrl, MB_API_KEY: adminApiKey },
    });
    if (result.exitCode === 0) {
      return true;
    }
    if (result.exitCode === UNKNOWN_SETTING_EXIT_CODE) {
      return false;
    }
    throw new Error(`the serialization-entity-files probe failed: ${result.stderr}`);
  } finally {
    await cleanupConfigHome(configHome);
  }
}

// Probed only for a lane the server's features let through: a server without the serialization
// feature can answer the setting read with an error the probe doesn't expect.
let entityFilesProbe: Promise<boolean> | null = null;
function entityFilesReported(): Promise<boolean> {
  entityFilesProbe ??= reportsEntityFiles();
  return entityFilesProbe;
}

const NO_ENTITY_FILES_REASON =
  "this server doesn't report its entity files (the serialization-entity-files setting), so it predates the serialization lint";

const skipReason =
  requireServer(LANE, ["serializationLint", "lintReport"]) ??
  requireSeeded(LANE, await entityFilesReported(), NO_ENTITY_FILES_REASON);

const TEST_LANE = "serialization › test on a server without ad hoc runs";

const testSkipReason =
  requireServer(TEST_LANE, ["serializationLint"]) ??
  requireServerWithout(TEST_LANE, ["dataTestAdhoc"]) ??
  requireSeeded(TEST_LANE, await entityFilesReported(), NO_ENTITY_FILES_REASON);

const BROKEN_FILE = "collections/main/broken.yaml";

const BROKEN_FILE_REPORT = {
  status: "failed",
  summary: { errors: 1, warnings: 0, files: 2 },
  rules: {
    "read-error": {
      severity: "error",
      description: "The file does not read as an entity of a model that serialization supports.",
    },
  },
  results: [
    {
      rule_id: "read-error",
      file: BROKEN_FILE,
      message: `Failed to read file: ${BROKEN_FILE}`,
      detail:
        "while parsing a flow sequence\n in 'reader', line 1, column 7:\n    name: [unclosed\n          ^\nexpected ',' or ']', but got <stream end>\n in 'reader', line 2, column 1:\n    \n    ^\n",
    },
  ],
};

const PASSED_INSTANCE_LINT = {
  status: "passed",
  summary: { errors: 0, warnings: 0, entities: 0 },
  entities: {},
  rules: {},
  results: [],
};

let bootstrap: E2EBootstrap;
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

// `cwd` is the directory the command reads its paths from, or null for one that reads none.
async function mb(args: string[], cwd: string | null) {
  const configHome = await mkTempConfigHome();
  try {
    return await runCli({
      args,
      configHome,
      ...(cwd === null ? {} : { cwd }),
      env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey },
    });
  } finally {
    await cleanupConfigHome(configHome);
  }
}

// A repository holding the files `files` maps each path to the text of.
async function repository(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "mb-serialization-e2e-"));
  tempDirs.push(root);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

// A collection's file as Metabase's export writes it.
function collectionFile(entityId: string, name: string): string {
  return [
    `name: ${name}`,
    `entity_id: ${entityId}`,
    `slug: ${name.toLowerCase().replaceAll(" ", "_")}`,
    "serdes/meta:",
    "- model: Collection",
    "",
  ].join("\n");
}

async function collectionStatus(entityId: string): Promise<string | undefined> {
  const body = JSON.stringify({ entity_ids: { collection: [entityId] } });
  const result = await mb(["eid", "--body", body, "--json"], null);
  expect(result.exitCode, result.stderr).toBe(0);
  return parseJson(result.stdout, EidTranslateResult).entity_ids[entityId]?.status;
}

describe.skipIf(skipReason !== null)("serialization import", () => {
  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  it("refuses files that fail the lint and imports none of them", async () => {
    const entityId = nanoId();
    const root = await repository({
      "collections/main/kept_out.yaml": collectionFile(entityId, "Kept out"),
      [BROKEN_FILE]: "name: [unclosed\n",
    });

    const result = await mb(["serialization", "import", "--folder", "collections", "--json"], root);

    expect(result.exitCode).toBe(1);
    expect(cliErrorCategory(result.stderr)).toBe("failed");
    expect(cliErrorMessage(result.stderr)).toBe(
      "serialization lint failed: 1 error; nothing was imported",
    );
    expect(parseJson(result.stdout, SerializationImportResult)).toEqual({
      serialization_lint: BROKEN_FILE_REPORT,
      imported: false,
      lint: null,
      lint_errors: null,
    });
    expect(await collectionStatus(entityId)).toBe("not-found");
  });

  it("imports files that pass the lint, then reports the instance's lint", async () => {
    const entityId = nanoId();
    const root = await repository({
      "collections/main/imported.yaml": collectionFile(entityId, "Imported by mb"),
    });

    const result = await mb(["serialization", "import", "--folder", "collections", "--json"], root);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, SerializationImportResult)).toEqual({
      serialization_lint: {
        status: "passed",
        summary: { errors: 0, warnings: 0, files: 1 },
        rules: {},
        results: [],
      },
      imported: true,
      lint: PASSED_INSTANCE_LINT,
      lint_errors: { from_import: 0, elsewhere: 0 },
    });
    expect(await collectionStatus(entityId)).toBe("ok");
  });
});

// A transform test as Metabase's export writes it, of the transform with `transformId`.
function transformTestFile(entityId: string, transformId: string): string {
  return [
    "name: keeps every row",
    `entity_id: ${entityId}`,
    `transform_id: ${transformId}`,
    "inputs:",
    "- {table: {schema: public, name: orders}, format: sql, sql: SELECT 1 AS id}",
    "expectations:",
    "- {type: empty, name: no rows, sql: SELECT 1 WHERE 1 = 0}",
    "serdes/meta:",
    "- model: TransformTest",
    "",
  ].join("\n");
}

describe.skipIf(testSkipReason !== null)("serialization test", () => {
  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  it("refuses the run as a capability this server lacks, never running a test", async () => {
    const root = await repository({
      "collections/main/transforms/orders/keeps.yaml": transformTestFile(nanoId(), nanoId()),
    });

    const result = await mb(["serialization", "test", "--folder", "collections", "--json"], root);

    expect(result.exitCode).toBe(2);
    expect(cliErrorCategory(result.stderr)).toBe("capability");
    expect(cliErrorMessage(result.stderr)).toContain("This operation requires Metabase v67+");
    expect(result.stdout).toBe("");
  });
});
