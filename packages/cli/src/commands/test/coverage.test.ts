import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { runCommand } from "citty";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";

import type { DataTestRunStatus } from "@metabase/client/domain/data-test";
import type { DependencyEdge, DependencyNode } from "@metabase/client/domain/dependency";
import { parseJson } from "@metabase/client/json";
import { thrownBy } from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import { TestCoverage } from "../../core/test-coverage";
import coverageCommand from "./coverage";

// A fake Metabase 66 serving Project Linter as stats-remote-sync defines it: six questions in the
// app's collection, two metrics, four segments and two measures over its marts, and ten transforms,
// nine of them under sixteen tests whose newest runs passed, failed, errored or never happened.

const LOOPBACK = "127.0.0.1";
const APP_ID = 3;

const APP = {
  id: APP_ID,
  slug: "project-linter",
  name: "Project Linter",
  description: null,
  version: 4,
  outdated: false,
  bundle_path: "dist/index.js",
  enabled: true,
  allowed_hosts: [],
  resource_collection_id: 7,
  bundle_hash: null,
  created_at: "2026-11-04T00:00:00Z",
  updated_at: "2026-11-04T00:00:00Z",
};

type NodeType = DependencyNode["type"];

function node(type: NodeType, id: number, data: DependencyNode["data"]): DependencyNode {
  return { id, type, data, dependents_count: null };
}

const QUESTIONS = [
  "findings",
  "lintRules",
  "liveProjects",
  "projectArtifacts",
  "projectUpdates",
  "sourceHealth",
];
const METRICS = ["lint_compliance_rate", "projects_failing_an_error_rule"];
const SEGMENTS = ["in_grace", "live_project", "failing_an_error_rule", "stale_update"];
const MEASURES = ["open_findings", "projects"];

const NEVER = null;

// Each transform with the status of each of its tests' newest run, `NEVER` for a test never run.
const TRANSFORMS: ReadonlyArray<readonly [string, ReadonlyArray<DataTestRunStatus | null>]> = [
  ["cfg_linear_lint_rule", ["passed"]],
  ["cfg_linear_tracker", []],
  ["int_linear_project_facts", ["passed", "passed"]],
  ["int_linear_source_health", ["passed", "failed", NEVER]],
  ["mart_linear_project", ["failed"]],
  ["mart_linear_project_artifact", ["passed", "passed"]],
  ["mart_linear_project_finding", ["passed", "passed", "error", "passed"]],
  ["mart_linear_project_finding_daily", [NEVER]],
  ["mart_linear_project_update", ["passed"]],
  ["stg_linear_project", ["passed"]],
];

const TRANSFORM_ID_BASE = 100;
const QUESTION_ID_BASE = 10;
const METRIC_ID_BASE = 20;
const SEGMENT_ID_BASE = 30;
const MEASURE_ID_BASE = 40;
const TABLE_ID_BASE = 200;
// A transform outside the app, whose test the transform test list carries too.
const OUTSIDE_TRANSFORM_ID = 999;

const NODES: DependencyNode[] = [
  node("data-app", APP_ID, { name: APP.name, slug: APP.slug }),
  ...QUESTIONS.map((name, i) => node("card", QUESTION_ID_BASE + i, { name, type: "question" })),
  ...METRICS.map((name, i) => node("card", METRIC_ID_BASE + i, { name, type: "metric" })),
  ...SEGMENTS.map((name, i) => node("segment", SEGMENT_ID_BASE + i, { name })),
  ...MEASURES.map((name, i) => node("measure", MEASURE_ID_BASE + i, { name })),
  ...TRANSFORMS.map(([name], i) => node("transform", TRANSFORM_ID_BASE + i, { name })),
  ...TRANSFORMS.map(([name], i) =>
    node("table", TABLE_ID_BASE + i, { name, display_name: name, schema: "eng_tracker" }),
  ),
];

const EDGES: DependencyEdge[] = QUESTIONS.map((_name, i) => ({
  from_entity_type: "data-app",
  from_entity_id: APP_ID,
  to_entity_type: "card",
  to_entity_id: QUESTION_ID_BASE + i,
}));

const TEST_ID_BASE = 500;
const RUN_ID_BASE = 900;

interface FakeTest {
  transformId: number;
  status: DataTestRunStatus | null;
}

const FAKE_TESTS: FakeTest[] = [
  ...TRANSFORMS.flatMap(([, statuses], i) =>
    statuses.map((status) => ({ transformId: TRANSFORM_ID_BASE + i, status })),
  ),
  { transformId: OUTSIDE_TRANSFORM_ID, status: "failed" },
];

function wireTest({ transformId, status }: FakeTest, index: number) {
  const id = TEST_ID_BASE + index;
  const lastRun =
    status === null
      ? null
      : {
          id: RUN_ID_BASE + index,
          test_type: "transform",
          test_id: id,
          status,
          initiated_by: 1,
          database_id: 2,
          start_time: "2026-12-10T09:00:00Z",
          end_time: "2026-12-10T09:00:04Z",
          last_heartbeat: "2026-12-10T09:00:04Z",
        };
  return {
    id,
    entity_id: `test-entity-id-${String(id)}`,
    transform_id: transformId,
    creator_id: 1,
    name: `case ${String(index)}`,
    description: null,
    now: null,
    inputs: [],
    expectations: [{ type: "empty", name: "no rows", sql: "SELECT 1 WHERE 1 = 0" }],
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    last_run: lastRun,
  };
}

const PROPERTIES = {
  version: { tag: "v1.66.0" },
  "token-features": { "data-apps": true, dependencies: true, "transforms-testing": true },
};

const ROUTES: Readonly<Record<string, unknown>> = {
  "/api/session/properties": PROPERTIES,
  [`/api/ee/apps/${APP.slug}`]: APP,
  [`/api/ee/dependencies/graph?type=data-app&id=${String(APP_ID)}`]: { nodes: NODES, edges: EDGES },
  "/api/ee/transform-test": FAKE_TESTS.map(wireTest),
  "/api/ee/card-test?include-archived=true": [],
  "/api/ee/segment-test?include-archived=true": [],
  "/api/ee/measure-test?include-archived=true": [],
};

const NOT_FOUND_STATUS = 404;

interface FakeMetabase {
  url: string;
  requests: string[];
  close(): Promise<void>;
}

async function fakeMetabase(): Promise<FakeMetabase> {
  const requests: string[] = [];
  const answer = (request: IncomingMessage, response: ServerResponse): void => {
    const path = request.url ?? "/";
    requests.push(`${request.method ?? "GET"} ${path}`);
    const body = ROUTES[path];
    if (body === undefined) {
      response.writeHead(NOT_FOUND_STATUS, { "content-type": "application/json" });
      response.end(JSON.stringify("API endpoint does not exist."));
      return;
    }
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  };
  const server: Server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the fake Metabase has no port");
  }
  return {
    url: `http://${LOOPBACK}:${String(address.port)}`,
    requests,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe("test coverage command against a fake Project Linter", () => {
  let home: TempConfigHome;
  let metabase: FakeMetabase;
  let stdout: string;
  let stderr: string;
  let previousExitCode: typeof process.exitCode;

  beforeEach(async () => {
    home = setupTempConfigHome();
    metabase = await fakeMetabase();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    stdout = "";
    stderr = "";
    process.env["MB_URL"] = metabase.url;
    process.env["MB_API_KEY"] = "mb_coverage_test_key";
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

  afterEach(async () => {
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
    await metabase.close();
    home.cleanup();
  });

  async function coverageJson(): Promise<TestCoverage> {
    await runCommand(coverageCommand, { rawArgs: ["--data-app", APP.slug, "--json"] });
    expect(stderr).toBe("");
    return parseJson(stdout, TestCoverage);
  }

  it("counts every entity behind the app, and the transform tests the server holds for them", async () => {
    const report = await coverageJson();

    expect(process.exitCode).toBeUndefined();
    expect(report.app).toEqual({ id: APP_ID, slug: APP.slug, name: APP.name });
    expect(report.summary).toEqual({
      entities: 24,
      covered: 9,
      uncovered: 15,
      tests: 16,
      passing: 11,
      failing: 3,
      unrun: 2,
      by_kind: {
        transform: { entities: 10, covered: 9, tests: 16 },
        metric: { entities: 2, covered: 0, tests: 0 },
        question: { entities: 6, covered: 0, tests: 0 },
        segment: { entities: 4, covered: 0, tests: 0 },
        measure: { entities: 2, covered: 0, tests: 0 },
      },
    });
  });

  it("reads the app, its graph and one test list per type it reaches, and nothing per entity", async () => {
    await coverageJson();

    expect(metabase.requests.toSorted()).toEqual([
      `GET /api/ee/apps/${APP.slug}`,
      "GET /api/ee/card-test?include-archived=true",
      `GET /api/ee/dependencies/graph?type=data-app&id=${String(APP_ID)}`,
      "GET /api/ee/measure-test?include-archived=true",
      "GET /api/ee/segment-test?include-archived=true",
      "GET /api/ee/transform-test",
      "GET /api/session/properties",
    ]);
  });

  it("reports a transform with each test's newest run, a never-run one included", async () => {
    const report = await coverageJson();

    expect(report.entities.find((entity) => entity.name === "int_linear_source_health")).toEqual({
      ref: "transform:103",
      type: "transform",
      kind: "transform",
      id: 103,
      name: "int_linear_source_health",
      status: "failing",
      test_count: 3,
      tests: [
        {
          ref: "transform-test:503",
          id: 503,
          name: "case 3",
          status: "passed",
          last_run_id: 903,
          last_run_at: "2026-12-10T09:00:00Z",
        },
        {
          ref: "transform-test:504",
          id: 504,
          name: "case 4",
          status: "failed",
          last_run_id: 904,
          last_run_at: "2026-12-10T09:00:00Z",
        },
        {
          ref: "transform-test:505",
          id: 505,
          name: "case 5",
          status: "never-run",
          last_run_id: null,
          last_run_at: null,
        },
      ],
    });
  });

  it("refuses a call that names no data app before any request", async () => {
    const error = await thrownBy(() => runCommand(coverageCommand, { rawArgs: ["--json"] }));

    assert(error instanceof Error, "expected an Error");
    expect({ name: error.name, message: error.message }).toEqual({
      name: "CLIError",
      message: "Missing required argument: --data-app",
    });
    expect(metabase.requests).toEqual([]);
  });

  it("names the one untested transform as uncovered", async () => {
    const report = await coverageJson();

    expect(
      report.entities
        .filter((entity) => entity.type === "transform" && entity.status === "uncovered")
        .map((entity) => entity.ref),
    ).toEqual(["transform:101"]);
  });

  it("prints the counts, the coverage per kind and one row per entity as text", async () => {
    await runCommand(coverageCommand, { rawArgs: ["--data-app", APP.slug, "--format", "text"] });

    const lines = stdout.split("\n");
    expect(lines.slice(0, 2)).toEqual([
      "Project Linter (project-linter): 9 of 24 entities covered by 16 tests: 11 passing, 3 failing, 2 unrun",
      "transform 9/10, metric 0/2, question 0/6, segment 0/4, measure 0/2",
    ]);
    expect(lines.filter((line) => line.includes("transform:103"))).toEqual([
      "│ failing   │ transform:103 │ transform │ int_linear_source_health          │ 3 (1 failed, 1 never-run) │",
    ]);
  });
});
