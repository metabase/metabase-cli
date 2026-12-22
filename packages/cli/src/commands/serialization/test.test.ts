import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { DataTestAdhocRun, DataTestAdhocRunWithHealth } from "@metabase/client/domain/data-test";
import { isFileNotFoundError } from "@metabase/client/errors";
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
import serializationTestCommand from "./test";

const TARGET = { url: "https://mb.example.com", apiKey: "secret-key" };
const TOKEN = { "transforms-testing": true, serialization: true };
const HEALTH_TOKEN = { ...TOKEN, "data-test-quality": true };
const ENTITY_FILE_PATTERNS = [
  "collections/**/*.yaml",
  "data_apps/**/data_app.yaml",
  "data_test_fixtures/**/*.yaml",
];
const PATTERNS_URL = `${TARGET.url}/api/setting/serialization-entity-files`;
const ADHOC_URL = `${TARGET.url}/api/ee/data-test-run/adhoc`;
const TRANSFORM_FILE = "collections/main/transforms/orders.yaml";
const KEPT_FILE = "collections/main/transforms/orders/kept.yaml";
const NO_NEGATIVES_FILE = "collections/main/transforms/orders/no_negatives.yaml";
const FIXTURE_FILE = "data_test_fixtures/raw_orders.yaml";
const APP_FILE = "data_apps/sales/data_app.yaml";
const KEPT_ID = "testKept000000000001";
const NO_NEGATIVES_ID = "testNoNegatives00001";
const SUBJECT = { entity_id: "transformOrders000001", from: "archive" } as const;

const TRANSFORM_YAML = `name: orders
entity_id: transformOrders000001
source:
  type: query
  query:
    database: Shop
    stages:
    - native: SELECT * FROM raw.orders
target:
  type: table
  name: orders
serdes/meta:
- model: Transform
`;

function testYaml(entityId: string, input: string): string {
  return `name: ${entityId}
entity_id: ${entityId}
transform_id: transformOrders000001
inputs:
- ${input}
expectations:
- type: empty
  name: none
serdes/meta:
- model: TransformTest
`;
}

const SQL_INPUT = "{table: {schema: raw, name: orders}, format: sql, sql: SELECT 1}";
const FIXTURE_INPUT =
  "{table: {schema: raw, name: orders}, format: fixture, fixture_id: fixtureRawOrders00001}";
const FIXTURE_YAML = `entity_id: fixtureRawOrders00001
name: raw orders
serdes/meta:
- model: TestFixture
`;

const MODEL_FILE = "collections/main/cards/named_orders.yaml";
const MODEL_YAML = `name: Named orders
entity_id: cardNamedOrders000001
type: model
dataset_query:
  database: Shop
  stages:
  - native: SELECT * FROM raw.orders WHERE id IS NOT NULL
serdes/meta:
- model: Card
`;
const NO_PICK_SUMMARY =
  "No test, entity under test or fixture among the entity files sent changed since HEAD.\n";

const PASSED_TEST = {
  test_type: "transform",
  entity_id: KEPT_ID,
  name: KEPT_ID,
  file: KEPT_FILE,
  subject: SUBJECT,
  status: "passed",
  result: {
    status: "passed",
    expectations: [{ name: "none", type: "empty", status: "passed" }],
    tables: { mb_test_3f2a: "raw.orders" },
  },
} as const;

const REFUSED_TEST = {
  test_type: "transform",
  entity_id: NO_NEGATIVES_ID,
  name: NO_NEGATIVES_ID,
  file: NO_NEGATIVES_FILE,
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

function unsentRefusal(path: string): string {
  return `The tests that ${path} picked would read the instance's version of it, as no file sent holds its entity id: send it with --folder or --file, or, for a file deleted or renamed away from .yaml, change the tests that read it`;
}

async function archivedPaths(archive: Uint8Array): Promise<string[]> {
  const { stdout } = await runProcess("tar", ["-tzf", "-"], { stdin: archive });
  return stdout.trim().split("\n").toSorted();
}

interface Upload {
  paths: string[];
  // The `tests` part as sent, or null when the request had none.
  tests: string | null;
  health: string | null;
}

interface Served {
  capture: FetchCapture;
  uploads: Upload[];
}

describe("serialization test command", () => {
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

  async function git(...args: string[]): Promise<void> {
    const identity = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
    await runProcess("git", ["-C", repo, ...identity, "-c", "commit.gpgsign=false", ...args]);
  }

  async function commitAll(message: string): Promise<void> {
    await git("add", "--all");
    await git("commit", "--quiet", "--message", message);
  }

  function serve(script: FetchScript): Served {
    const capture = captureFetch(script);
    const uploads: Upload[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const body = init?.body;
      const file = body instanceof FormData ? body.get("file") : null;
      if (body instanceof FormData && file instanceof Blob) {
        const tests = body.get("tests");
        const health = body.get("health");
        uploads.push({
          paths: await archivedPaths(new Uint8Array(await file.arrayBuffer())),
          tests: typeof tests === "string" ? tests : null,
          health: typeof health === "string" ? health : null,
        });
      }
      return capture.fetch(input, init);
    };
    vi.stubGlobal("fetch", fetchImpl);
    return { capture, uploads };
  }

  async function run(...rawArgs: string[]): Promise<void> {
    await runCommand(serializationTestCommand, { rawArgs });
  }

  beforeEach(async () => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    for (const name of ["URL", "API_KEY", "PROFILE"]) {
      vi.stubEnv(`MB_${name}`, undefined);
      vi.stubEnv(`METABASE_${name}`, undefined);
    }
    await seedProbedProfile("default", probeAt(67, TOKEN), TARGET);
    repo = mkdtempSync(join(tmpdir(), "mb-serialization-test-repo-"));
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
    put(TRANSFORM_FILE, TRANSFORM_YAML);
    put(KEPT_FILE, testYaml(KEPT_ID, SQL_INPUT));
    put(NO_NEGATIVES_FILE, testYaml(NO_NEGATIVES_ID, FIXTURE_INPUT));
    put(FIXTURE_FILE, FIXTURE_YAML);
    put(APP_FILE, "name: sales\n");
    put("collections/main/notes.md", "notes\n");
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

  describe("every test in the files", () => {
    it("sends the entity files of the folders as one archive, with no pick, and prints the run", async () => {
      const { capture, uploads } = serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        jsonResponse(PASSED_RUN),
      ]);

      await run("--folder", "collections", "--folder", "data_test_fixtures", "--json");

      expect(process.exitCode).toBe(0);
      expect(capture.calls.map(({ url, method }) => ({ url, method }))).toEqual([
        { url: PATTERNS_URL, method: "GET" },
        { url: ADHOC_URL, method: "POST" },
      ]);
      expect(uploads).toEqual([
        {
          paths: [TRANSFORM_FILE, KEPT_FILE, NO_NEGATIVES_FILE, FIXTURE_FILE],
          tests: null,
          health: null,
        },
      ]);
      expect(parseJson(stdout, DataTestAdhocRun)).toEqual(PASSED_RUN);
    });

    it("prints a passing run as text and exits 0", async () => {
      serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", "collections", "--format", "text");

      expect(process.exitCode).toBe(0);
      expect(stdout).toBe(
        `1 test in the entity files sent passed.\n  transform test "${KEPT_ID}" (${KEPT_FILE}) passed 1 expectation.\n`,
      );
    });

    it("lists each test with its file, and exits 1 when one does not pass", async () => {
      serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(FAILED_RUN)]);

      await run("--folder", ".", "--format", "text");

      expect(process.exitCode).toBe(1);
      expect(stdout).toBe(
        [
          "1 of 2 tests in the entity files sent did not pass.",
          `  transform test "${KEPT_ID}" (${KEPT_FILE}) passed 1 expectation.`,
          `  transform test "${NO_NEGATIVES_ID}" (${NO_NEGATIVES_FILE}, against the instance's entity) refused: The query under test reads tables with no test input: public.orders`,
          "",
        ].join("\n"),
      );
      expect(stderr).toContain("1 of 2 tests in the entity files sent did not pass.");
    });

    it("exits 1 when the files sent hold no test, which the server passes", async () => {
      serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse({ status: "passed", results: [] })]);

      await run("--file", APP_FILE, "--json");

      expect(process.exitCode).toBe(1);
      expect(errorMessageOf(stderr)).toBe("No test ran: the entity files sent hold no test.");
    });

    it("refuses on Metabase 66, which has no route for the run, as too old", async () => {
      await seedProbedProfile("default", probeAt(66, TOKEN), TARGET);
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        routeMissingResponse(),
        jsonResponse({ version: { tag: "v1.66.0" }, "token-features": TOKEN }),
      ]);

      await run("--folder", "collections", "--test", KEPT_ID, "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(
        "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.\nOr install an `@metabase/cli` release that targets this server.",
      );
    });

    it.each([
      ["an absolute path", () => join(repo, "collections")],
      ["a path through ..", () => join("..", basename(repo), "collections")],
    ])(
      "takes a folder named as %s, and refuses none of its correctly placed tests",
      async (_how, folder) => {
        const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

        await run("--folder", folder(), "--json");

        expect(process.exitCode).toBe(0);
        expect(uploads.map((upload) => upload.paths)).toEqual([
          [TRANSFORM_FILE, KEPT_FILE, NO_NEGATIVES_FILE],
        ]);
      },
    );

    it("prints a test that ended in error with no message", async () => {
      const { result: _result, ...ranTest } = PASSED_TEST;
      const withoutResult = { ...ranTest, status: "error", error: { message: null } };
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        jsonResponse({ status: "failed", results: [withoutResult] }),
      ]);

      await run("--folder", "collections", "--format", "text");

      expect(process.exitCode).toBe(1);
      expect(stdout).toBe(
        `1 of 1 test in the entity files sent did not pass.\n  transform test "${KEPT_ID}" (${KEPT_FILE}) error: no message\n`,
      );
    });

    it("refuses a test file that doesn't read as YAML before the upload, naming it", async () => {
      put("collections/main/transforms/orders/broken.yaml", "name: [unclosed\n");
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", "collections", "--json");

      expect(process.exitCode).toBe(1);
      expect(errorMessageOf(stderr)).toContain(
        "collections/main/transforms/orders/broken.yaml: invalid YAML",
      );
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it("refuses two test files with one entity id before the upload, naming both", async () => {
      const copy = "collections/main/transforms/orders/kept_again.yaml";
      put(copy, testYaml(KEPT_ID, SQL_INPUT));
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", "collections", "--json");

      expect(process.exitCode).toBe(1);
      expect(errorMessageOf(stderr)).toBe(
        `${KEPT_FILE} and ${copy} hold tests with one entity id, ${KEPT_ID}: give each test its own entity id`,
      );
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it("refuses a folder holding a test beside a data app's source, which Metabase would skip", async () => {
      put("data_apps/sales/src/tests/kept.yaml", testYaml("testBesideTheApp0001", SQL_INPUT));
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", ".", "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(
        "Metabase reads no test from data_apps/sales/src/tests/kept.yaml, as none is an entity file: move each test to the folder beside its entity's file that has the file's name, such as `orders/` for `orders.yaml`, in a file whose name ends in `.yaml`, where an export writes it",
      );
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it("refuses a test beside a data app's source that doesn't read as YAML, as it does one that reads", async () => {
      const misplaced = "data_apps/sales/src/tests/kept.yaml";
      put(misplaced, `${testYaml("testBesideTheApp0001", SQL_INPUT)}description: [unclosed\n`);
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", ".", "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(
        `Metabase reads no test from ${misplaced}, as none is an entity file: move each test to the folder beside its entity's file that has the file's name, such as \`orders/\` for \`orders.yaml\`, in a file whose name ends in \`.yaml\`, where an export writes it`,
      );
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it.each([".yml", ".YAML"])(
      "refuses a test in a file whose name ends in %s, which Metabase doesn't read",
      async (extension) => {
        const misplaced = `collections/main/transforms/orders/kept_again${extension}`;
        put(misplaced, testYaml("testKeptAgain0000001", SQL_INPUT));
        const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

        await run("--folder", ".", "--json");

        expect(process.exitCode).toBe(2);
        expect(errorMessageOf(stderr)).toBe(
          `Metabase reads no test from ${misplaced}, as none is an entity file: move each test to the folder beside its entity's file that has the file's name, such as \`orders/\` for \`orders.yaml\`, in a file whose name ends in \`.yaml\`, where an export writes it`,
        );
        expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
      },
    );

    async function mkfifo(path: string): Promise<void> {
      await runProcess("mkfifo", [path]);
    }

    it.each([
      ["a folder", () => put("docs/archive.yaml/readme.txt", "old exports\n")],
      ["a dangling link", () => symlinkSync("missing.yaml", join(repo, "notes.yaml"))],
      [
        "an unreadable file",
        () => {
          put("secret.yaml", "a: 1\n");
          chmodSync(join(repo, "secret.yaml"), 0o000);
        },
      ],
      ["a link to itself", () => symlinkSync("loop.yaml", join(repo, "loop.yaml"))],
      ["a named pipe", () => mkfifo(join(repo, "pipe.yaml"))],
    ])("runs the files of a folder that holds %s named like a YAML file", async (_what, create) => {
      await create();
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--json");

      expect(process.exitCode).toBe(0);
      expect(uploads.map((upload) => upload.tests)).toEqual([null]);
    });
  });

  describe("secrets in the output", () => {
    const SECRET = "hunter2-plain-secret";

    it("prints no line of a file that isn't sent and holds a custom tag", async () => {
      put("notes/prod.yaml", `db:\n  password: !env ${SECRET}\n`);
      const warnings = vi.spyOn(process, "emitWarning").mockImplementation(() => undefined);
      serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--json");

      expect(process.exitCode).toBe(0);
      expect(warnings.mock.calls.map(([warning]) => String(warning))).toEqual([]);
      expect(stderr).not.toContain(SECRET);
    });

    it("names a file with a syntax error on the line of a password, and prints no secret", async () => {
      const database = "collections/main/databases/shop.yaml";
      put(
        database,
        `name: Shop\ndetails:\n  password: "${SECRET}\nserdes/meta:\n- model: Database\n`,
      );
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", ".", "--json");

      expect(process.exitCode).toBe(1);
      expect(errorMessageOf(stderr)).toBe(
        `${database}: invalid YAML: MISSING_CHAR at line 6, column 1`,
      );
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it("masks a password in a JDBC URL that a test's error quotes", async () => {
      const { result: _result, ...ranTest } = PASSED_TEST;
      const erroredTest = {
        ...ranTest,
        status: "error",
        error: {
          message: `Connection to jdbc:postgresql://h/db?user=u&password=${SECRET} refused`,
        },
      };
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        jsonResponse({ status: "failed", results: [erroredTest] }),
      ]);

      await run("--folder", ".", "--format", "text");

      expect(process.exitCode).toBe(1);
      expect(stdout).toContain(
        `transform test "${KEPT_ID}" (${KEPT_FILE}) error: Connection to jdbc:postgresql://h/db?user=u&password=[REDACTED] refused\n`,
      );
    });

    it("masks a password in a JDBC URL that a test's error quotes, with --json", async () => {
      const { result: _result, ...ranTest } = PASSED_TEST;
      const quoted = `Connection to jdbc:postgresql://h/db?user=u&password=${SECRET} refused`;
      const masked = "Connection to jdbc:postgresql://h/db?user=u&password=[REDACTED] refused";
      const erroredTest = { ...ranTest, status: "error", error: { message: quoted } };
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        jsonResponse({ status: "failed", results: [erroredTest] }),
      ]);

      await run("--folder", ".", "--json");

      expect(process.exitCode).toBe(1);
      expect(parseJson(stdout, DataTestAdhocRun).results).toEqual([
        { ...erroredTest, error: { message: masked } },
      ]);
    });

    it("masks a password in a JDBC URL that an expectation's error quotes, with --json", async () => {
      const quoted = `Connection to jdbc:postgresql://h/db?user=u&password=${SECRET} refused`;
      const masked = "Connection to jdbc:postgresql://h/db?user=u&password=[REDACTED] refused";
      const errored = { name: "none", type: "empty", status: "error" };
      const failedTest = {
        ...PASSED_TEST,
        status: "failed",
        result: {
          ...PASSED_TEST.result,
          status: "error",
          expectations: [{ ...errored, error: { type: "query", message: quoted } }],
        },
      };
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        jsonResponse({ status: "failed", results: [failedTest] }),
      ]);

      await run("--folder", ".", "--json");

      expect(process.exitCode).toBe(1);
      expect(parseJson(stdout, DataTestAdhocRun).results).toEqual([
        {
          ...failedTest,
          result: {
            ...failedTest.result,
            expectations: [{ ...errored, error: { type: "query", message: masked } }],
          },
        },
      ]);
    });

    it("masks a password in a JDBC URL that a server error quotes", async () => {
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        jsonResponse({ message: `Cannot reach jdbc:postgresql://h/db?password=${SECRET}` }, 500),
      ]);

      await run("--folder", ".", "--json");

      expect(process.exitCode).toBe(1);
      expect(stderr).not.toContain(SECRET);
      expect(stderr).toContain("jdbc:postgresql://h/db?password=[REDACTED]");
    });
  });

  describe("--test", () => {
    it("leaves alone a test backed up in a dot folder, such as ./.scratch, and sends it nowhere", async () => {
      put(".scratch/kept.yaml", testYaml(KEPT_ID, SQL_INPUT));
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--test", KEPT_ID, "--json");

      expect(process.exitCode).toBe(0);
      expect(uploads.map((upload) => upload.paths.includes(".scratch/kept.yaml"))).toEqual([false]);
    });

    it("sends the whole folder and picks the tests named, by entity id or by file", async () => {
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--test", NO_NEGATIVES_FILE, "--test", KEPT_ID, "--json");

      expect(process.exitCode).toBe(0);
      expect(uploads).toEqual([
        {
          paths: [TRANSFORM_FILE, KEPT_FILE, NO_NEGATIVES_FILE, APP_FILE, FIXTURE_FILE].toSorted(),
          tests: JSON.stringify([NO_NEGATIVES_ID, KEPT_ID]),
          health: null,
        },
      ]);
    });

    it.each([
      ["from the current folder", () => `./${KEPT_FILE}`],
      ["as an absolute path", () => join(repo, KEPT_FILE)],
    ])("picks a test named by its file %s", async (_how, ref) => {
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--test", ref(), "--json");

      expect(process.exitCode).toBe(0);
      expect(uploads.map((upload) => upload.tests)).toEqual([JSON.stringify([KEPT_ID])]);
    });

    it("refuses a name that no test among the files has, before the run", async () => {
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", ".", "--test", "testUnknown000000001", "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(
        "--test testUnknown000000001 names no test's entity id among the entity files sent",
      );
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it("refuses --test beside --dirty, before it reaches Metabase", async () => {
      const { capture } = serve([]);

      await run("--folder", ".", "--test", KEPT_ID, "--dirty", "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe("pass --test, or --dirty or --base, not both");
      expect(capture.calls).toEqual([]);
    });
  });

  describe("--health", () => {
    // Health is refused before the upload unless a probe the client makes says the token holds.
    const healthProbe = () =>
      jsonResponse({ version: { tag: "v1.67.0" }, "token-features": HEALTH_TOKEN });

    const HEALTHY_RUN = {
      ...PASSED_RUN,
      health: [
        {
          subject: {
            entity_id: "transformOrders000001",
            name: "orders",
            from: "archive",
            file: TRANSFORM_FILE,
          },
          tests: [KEPT_ID],
          status: "measured",
          enumerated: 41,
          mutants: 30,
          killed: 21,
          survived: 6,
          invalid: 3,
          catch_rate: 0.778,
          results: [
            {
              id: "drop-conjunct@12",
              operator: "drop-conjunct",
              verdict: "survived",
              diff: "--- original\n+++ mutant\n@@ -3 +3 @@\n-WHERE total > 0\n+WHERE TRUE\n",
            },
            {
              id: "flip-comparison@17",
              operator: "flip-comparison",
              verdict: "killed",
              caught_by: [{ test_entity_id: KEPT_ID, name: KEPT_ID, expectations: ["none"] }],
              diff: "--- original\n+++ mutant\n@@ -3 +3 @@\n-WHERE total > 0\n+WHERE total >= 0\n",
            },
            {
              id: "negate-comparison@17.1",
              operator: "negate-comparison",
              verdict: "invalid",
              error: { message: "The query under test failed." },
              diff: "--- original\n+++ mutant\n@@ -3 +3 @@\n-WHERE total > 0\n+WHERE NOT total > 0\n",
            },
          ],
        },
        {
          subject: { entity_id: "transformOther0000001", name: "other", from: "instance" },
          tests: [NO_NEGATIVES_ID],
          status: "not_measured",
          reason: { code: "not-native-sql", message: "The transform's query is MBQL." },
        },
      ],
    };

    it("refuses --health on a server with neither token for the run, without saying it runs without", async () => {
      const { uploads } = serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        jsonResponse({ version: { tag: "v1.67.0" }, "token-features": { serialization: true } }),
      ]);

      await run("--folder", "collections", "--health", "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(
        [
          "This operation requires the 'transforms-testing' premium feature (not enabled on this server).",
          "If this server does support it, rerun with --skip-preflight; a server without it may ignore or rewrite what it does not support and answer without saying so.",
        ].join("\n"),
      );
      expect(uploads).toEqual([]);
    });

    it.each([
      ["whose license lacks the data-test-quality token", { ...TOKEN, "data-test-quality": false }],
      ["too old to report the data-test-quality token", TOKEN],
    ])("refuses --health before the upload on a server %s", async (_what, tokens) => {
      const { uploads } = serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        jsonResponse({ version: { tag: "v1.67.0" }, "token-features": tokens }),
      ]);

      await run("--folder", "collections", "--health", "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(
        [
          "This operation requires the 'data-test-quality' premium feature (not enabled on this server).",
          "This Metabase's license doesn't include `data-test-quality`, or the server is too old to report it: `mb serialization test` runs without --health.",
          "If this server does support it, rerun with --skip-preflight; a server without it may ignore or rewrite what it does not support and answer without saying so.",
        ].join("\n"),
      );
      expect(uploads).toEqual([]);
    });

    it("asks for health and prints each entity's catch rate and missed mutants, exiting by the tests alone", async () => {
      const { uploads } = serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        healthProbe(),
        jsonResponse(HEALTHY_RUN),
      ]);

      await run("--folder", "collections", "--health", "--format", "text");

      expect(process.exitCode).toBe(0);
      expect(uploads.map((upload) => upload.health)).toEqual(["true"]);
      expect(stdout).toBe(
        [
          "1 test in the entity files sent passed.",
          `  transform test "${KEPT_ID}" (${KEPT_FILE}) passed 1 expectation.`,
          "Health, planted bugs the tests catch (report only):",
          `  transform "orders" (${TRANSFORM_FILE}): caught 21 of 27 mutants (78%), 3 invalid, 30 of 41 planted`,
          "    missed drop-conjunct@12:",
          "      --- original",
          "      +++ mutant",
          "      @@ -3 +3 @@",
          "      -WHERE total > 0",
          "      +WHERE TRUE",
          "  transform \"other\" (the instance's): not measured: The transform's query is MBQL. (not-native-sql)",
          "",
        ].join("\n"),
      );
    });

    it("says no transform was measured when health lists none, as for a run of card tests alone", async () => {
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        healthProbe(),
        jsonResponse({ ...PASSED_RUN, health: [] }),
      ]);

      await run("--folder", "collections", "--health", "--format", "text");

      expect(stdout).toBe(
        [
          "1 test in the entity files sent passed.",
          `  transform test "${KEPT_ID}" (${KEPT_FILE}) passed 1 expectation.`,
          "Health, planted bugs the tests catch (report only):",
          "  no transform measured: Metabase measures the transforms the tests ran against, and no other entity",
          "",
        ].join("\n"),
      );
    });

    it("prints the health report as Metabase answers it with --json", async () => {
      serve([jsonResponse(ENTITY_FILE_PATTERNS), healthProbe(), jsonResponse(HEALTHY_RUN)]);

      await run("--folder", "collections", "--health", "--json");

      expect(parseJson(stdout, DataTestAdhocRun)).toEqual(HEALTHY_RUN);
    });

    const HEALTH_SECRET = "hunter2-plain-secret";
    const QUOTED = `Connection to jdbc:postgresql://h/db?user=u&password=${HEALTH_SECRET} refused`;
    const MASKED = "Connection to jdbc:postgresql://h/db?user=u&password=[REDACTED] refused";

    // A planted bug whose run failed, and a transform whose control run failed, each quoting a URL.
    function healthQuoting(message: string) {
      return [
        {
          subject: {
            entity_id: "transformOrders000001",
            name: "orders",
            from: "archive",
            file: TRANSFORM_FILE,
          },
          tests: [KEPT_ID],
          status: "measured",
          enumerated: 1,
          mutants: 1,
          killed: 0,
          survived: 0,
          invalid: 1,
          catch_rate: null,
          results: [
            {
              id: "negate-comparison@17",
              operator: "negate-comparison",
              verdict: "invalid",
              error: { message },
              diff: "--- original\n+++ mutant\n@@ -3 +3 @@\n-WHERE total > 0\n+WHERE NOT total > 0\n",
            },
          ],
        },
        {
          subject: { entity_id: "transformOther0000001", name: "other", from: "instance" },
          tests: [NO_NEGATIVES_ID],
          status: "not_measured",
          reason: { code: "control-not-green", message },
        },
      ];
    }

    it("masks a password in a JDBC URL that a planted bug's error or a transform's reason quotes, with --json", async () => {
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        healthProbe(),
        jsonResponse({ ...PASSED_RUN, health: healthQuoting(QUOTED) }),
      ]);

      await run("--folder", "collections", "--health", "--json");

      expect(parseJson(stdout, DataTestAdhocRunWithHealth).health).toEqual(healthQuoting(MASKED));
    });

    it("masks a password in a JDBC URL that a transform's reason quotes, in text", async () => {
      serve([
        jsonResponse(ENTITY_FILE_PATTERNS),
        healthProbe(),
        jsonResponse({ ...PASSED_RUN, health: healthQuoting(QUOTED) }),
      ]);

      await run("--folder", "collections", "--health", "--format", "text");

      expect(stdout).toContain(
        `  transform "other" (the instance's): not measured: ${MASKED} (control-not-green)\n`,
      );
      expect(stdout).toContain(
        `  transform "orders" (${TRANSFORM_FILE}): caught 0 of 0 mutants (no rate), 1 invalid\n`,
      );
      expect(stdout).not.toContain(HEALTH_SECRET);
    });
  });

  describe("--dirty and --base", () => {
    beforeEach(async () => {
      await git("init", "--quiet");
      await commitAll("content");
    });

    it("picks a test whose own file changed", async () => {
      put(KEPT_FILE, testYaml(KEPT_ID, SQL_INPUT).replace("name: none", "name: still none"));
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(process.exitCode).toBe(0);
      expect(uploads.map((upload) => upload.tests)).toEqual([JSON.stringify([KEPT_ID])]);
    });

    it("picks every test of an entity whose file changed", async () => {
      put(TRANSFORM_FILE, TRANSFORM_YAML.replace("SELECT *", "SELECT id"));
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(uploads.map((upload) => upload.tests)).toEqual([
        JSON.stringify([KEPT_ID, NO_NEGATIVES_ID]),
      ]);
    });

    it("picks a test that reads a fixture that changed", async () => {
      put(FIXTURE_FILE, FIXTURE_YAML.replace("raw orders", "raw orders, again"));
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(uploads.map((upload) => upload.tests)).toEqual([JSON.stringify([NO_NEGATIVES_ID])]);
    });

    it("picks a test in a file git doesn't track yet", async () => {
      const added = "collections/main/transforms/orders/added.yaml";
      put(added, testYaml("testAdded00000000001", SQL_INPUT));
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(uploads.map((upload) => upload.tests)).toEqual([
        JSON.stringify(["testAdded00000000001"]),
      ]);
    });

    it("refuses a test that reads a fixture renamed to a file Metabase doesn't read, naming it", async () => {
      await git("mv", FIXTURE_FILE, "raw_orders.txt");
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(unsentRefusal("raw_orders.txt"));
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it.each([
      [
        "a changed fixture outside the folder sent",
        () => put(FIXTURE_FILE, FIXTURE_YAML.replace("raw orders", "raw orders, again")),
        "collections",
        FIXTURE_FILE,
      ],
      ["a deleted transform", () => rmSync(join(repo, TRANSFORM_FILE)), ".", TRANSFORM_FILE],
    ])("refuses a test that %s picked, naming the file", async (_what, change, folder, path) => {
      change();
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", folder, "--dirty", "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(unsentRefusal(path));
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it.each([
      ["transform", TRANSFORM_FILE, "FROM raw.orders", "FROM raw.orders WHERE FALSE"],
      ["fixture", FIXTURE_FILE, "raw orders", "raw orders, again"],
      [
        "transform, broken by a repeated key",
        TRANSFORM_FILE,
        "name: orders\n",
        "name: a\nname: b\n",
      ],
      ["transform, its target misspelled", TRANSFORM_FILE, "target:", "taget:"],
      ["transform, its model misspelled", TRANSFORM_FILE, "model: Transform", "model: Transfrom"],
    ])(
      "refuses an edited copy outside the files sent, naming it: %s",
      async (_what, original, from, to) => {
        const copy = `other/${original}`;
        put(copy, readFileSync(join(repo, original), "utf8"));
        await commitAll("a copy outside the files sent");
        put(copy, readFileSync(join(repo, copy), "utf8").replace(from, to));
        const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

        await run("--folder", "collections", "--folder", "data_test_fixtures", "--dirty", "--json");

        expect(process.exitCode).toBe(2);
        expect(errorMessageOf(stderr)).toBe(
          `The tests that ${copy} picked would read the file sent with its entity id, not ${copy}: make the change in that file, or delete the copy`,
        );
        expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
      },
    );

    it("refuses an edited copy in a dot folder that Metabase's patterns make an entity file", async () => {
      const copy = "collections/.old/orders.yaml";
      put(copy, TRANSFORM_YAML);
      await commitAll("a copy in a dot folder under collections");
      put(copy, TRANSFORM_YAML.replace("FROM raw.orders", "FROM raw.orders WHERE FALSE"));
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run(
        "--folder",
        "collections/main",
        "--folder",
        "data_test_fixtures",
        "--dirty",
        "--json",
      );

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(
        `The tests that ${copy} picked would read the file sent with its entity id, not ${copy}: make the change in that file, or delete the copy`,
      );
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it("runs the tests of an edited transform beside an unedited backup in a dot folder", async () => {
      put(".scratch/orders.yaml", TRANSFORM_YAML);
      put(TRANSFORM_FILE, TRANSFORM_YAML.replace("FROM raw.orders", "FROM raw.orders WHERE FALSE"));
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(process.exitCode).toBe(0);
      expect(uploads.map((upload) => upload.tests)).toEqual([
        JSON.stringify([KEPT_ID, NO_NEGATIVES_ID]),
      ]);
    });

    it.each([
      [
        "a transform moved to another file",
        () => moveUntracked(TRANSFORM_FILE, "collections/main/transforms/orders_clean.yaml"),
        [KEPT_ID, NO_NEGATIVES_ID],
      ],
      [
        "a fixture moved to another file",
        () => moveUntracked(FIXTURE_FILE, "data_test_fixtures/raw_orders_clean.yaml"),
        [NO_NEGATIVES_ID],
      ],
    ])("picks the tests of %s, which the files sent still hold", async (_what, move, picked) => {
      move();
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(process.exitCode).toBe(0);
      expect(uploads.map((upload) => upload.tests)).toEqual([JSON.stringify(picked)]);
    });

    it("picks the tests of a transform moved and rewritten in a commit since --base", async () => {
      await git("rm", "--quiet", TRANSFORM_FILE);
      put(
        "collections/main/transforms/orders_clean.yaml",
        [
          "{name: clean orders, entity_id: transformOrders000001,",
          "  source: {type: query, query: {database: Shop, stages: [{native: SELECT id FROM raw.orders}]}},",
          "  target: {type: table, name: orders_clean}, serdes/meta: [{model: Transform}]}",
          "",
        ].join("\n"),
      );
      await commitAll("move and rewrite the transform");
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--base", "HEAD~1", "--json");

      expect(process.exitCode).toBe(0);
      expect(uploads.map((upload) => upload.tests)).toEqual([
        JSON.stringify([KEPT_ID, NO_NEGATIVES_ID]),
      ]);
    });

    it.each([
      [
        "lost its serdes/meta",
        (text: string) => text.replace("serdes/meta:\n- model: TransformTest\n", ""),
      ],
      [
        "misspells its model",
        (text: string) => text.replace("model: TransformTest", "model: TransfromTest"),
      ],
    ])("refuses a changed test that %s, naming it", async (_what, edit) => {
      put(KEPT_FILE, edit(testYaml(KEPT_ID, SQL_INPUT)));
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(process.exitCode).toBe(1);
      expect(errorMessageOf(stderr)).toBe(
        `${KEPT_FILE} held a test before the change and holds none after it, so Metabase would not run it: restore its serdes/meta model, or delete the file`,
      );
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it("picks every test of an entity the change adds", async () => {
      rmSync(join(repo, TRANSFORM_FILE));
      await commitAll("tests before their transform");
      put(TRANSFORM_FILE, TRANSFORM_YAML);
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(process.exitCode).toBe(0);
      expect(uploads.map((upload) => upload.tests)).toEqual([
        JSON.stringify([KEPT_ID, NO_NEGATIVES_ID]),
      ]);
    });

    it("picks a test whose file git no longer tracks but the work tree holds, edited", async () => {
      await git("rm", "--cached", "--quiet", KEPT_FILE);
      put(KEPT_FILE, testYaml(KEPT_ID, SQL_INPUT).replace("name: none", "name: still none"));
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--dirty", "--json");

      expect(uploads.map((upload) => upload.tests)).toEqual([JSON.stringify([KEPT_ID])]);
    });

    it("picks the tests a committed change since --base affects", async () => {
      put(FIXTURE_FILE, FIXTURE_YAML.replace("raw orders", "raw orders, again"));
      await commitAll("fixture");
      const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

      await run("--folder", ".", "--base", "HEAD~1", "--json");

      expect(uploads.map((upload) => upload.tests)).toEqual([JSON.stringify([NO_NEGATIVES_ID])]);
    });

    it("sends nothing and exits 0 when a change affects no test", async () => {
      put("collections/main/notes.md", "other notes\n");
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", ".", "--dirty", "--format", "text");

      expect(process.exitCode).toBe(0);
      expect(stdout).toBe(NO_PICK_SUMMARY);
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it("says no health was measured when a change affects no test", async () => {
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", ".", "--dirty", "--health", "--format", "text");

      expect(process.exitCode).toBe(0);
      expect(stdout).toBe(`${NO_PICK_SUMMARY}No test ran, so no health was measured.\n`);
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    it("doesn't say that no test reads a changed model when a transform's query is built on it", async () => {
      put(MODEL_FILE, MODEL_YAML);
      put(
        TRANSFORM_FILE,
        TRANSFORM_YAML.replace(
          "- native: SELECT * FROM raw.orders",
          "- source-card: cardNamedOrders000001",
        ),
      );
      await commitAll("a transform on a model");
      put(MODEL_FILE, MODEL_YAML.replace(" WHERE id IS NOT NULL", ""));
      const { capture } = serve([jsonResponse(ENTITY_FILE_PATTERNS)]);

      await run("--folder", ".", "--dirty", "--format", "text");

      expect(process.exitCode).toBe(0);
      expect(stdout).toBe(NO_PICK_SUMMARY);
      expect(capture.calls.map((call) => call.url)).toEqual([PATTERNS_URL]);
    });

    // A move git sees as a deleted file and an untracked one, as a re-export writes it.
    function moveUntracked(from: string, to: string): void {
      put(to, readFileSync(join(repo, from), "utf8"));
      rmSync(join(repo, from));
    }

    // Some Node 24 releases follow the link in `rmSync`, and refuse it for a link to a folder.
    function relink(path: string, target: string): void {
      const link = join(repo, path);
      try {
        unlinkSync(link);
      } catch (error) {
        if (!isFileNotFoundError(error)) {
          throw error;
        }
      }
      symlinkSync(target, link);
    }

    it.each([
      [
        "a file with an ordinary name",
        () => put("notes/plain.yaml", "a: 1\n"),
        () => put("notes/plain.yaml", "a: 2\n"),
      ],
      [
        "a file with a newline in its name",
        () => put("notes/odd\nname.yaml", "a: 1\n"),
        () => put("notes/odd\nname.yaml", "a: 2\n"),
      ],
      [
        "a link to a folder",
        () => {
          put("notes/readme.md", "notes\n");
          relink("notes/shared.yaml", "../collections");
        },
        () => relink("notes/shared.yaml", "../data_apps"),
      ],
      [
        "a folder replaced by a file of the same name",
        () => put("notes/plain.yaml", "a: 1\n"),
        () => {
          rmSync(join(repo, "notes"), { recursive: true });
          put("notes", "now a file\n");
        },
      ],
      [
        "a folder replaced by a link to a file",
        () => put("notes/plain.yaml", "a: 1\n"),
        () => {
          rmSync(join(repo, "notes"), { recursive: true });
          put("notes.txt", "a file\n");
          relink("notes", "notes.txt");
        },
      ],
    ])(
      "picks a changed test beside a changed YAML path outside the files sent: %s",
      async (_what, create, change) => {
        create();
        await commitAll("notes");
        change();
        put(KEPT_FILE, testYaml(KEPT_ID, SQL_INPUT).replace("name: none", "name: still none"));
        const { uploads } = serve([jsonResponse(ENTITY_FILE_PATTERNS), jsonResponse(PASSED_RUN)]);

        await run("--folder", "collections", "--dirty", "--json");

        expect(process.exitCode).toBe(0);
        expect(uploads.map((upload) => upload.tests)).toEqual([JSON.stringify([KEPT_ID])]);
      },
    );

    it("refuses --dirty beside --base, before it reaches Metabase", async () => {
      const { capture } = serve([]);

      await run("--folder", ".", "--dirty", "--base", "HEAD", "--json");

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe("pass --dirty or --base, not both");
      expect(capture.calls).toEqual([]);
    });
  });
});
