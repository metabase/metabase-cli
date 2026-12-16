import { runCommand } from "citty";
import { afterEach, assert, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { DataTestRunStatus } from "@metabase/client/domain/data-test";
import type { DependencyEdge, DependencyNode } from "@metabase/client/domain/dependency";
import { parseJson } from "@metabase/client/json";
import {
  jsonResponse,
  routeMissingResponse,
  thrownBy,
} from "@metabase/client/testing/fetch-capture";

import { setupTempConfigHome, type TempConfigHome } from "../../core/auth/temp-config-home";
import coverageCommand, { TestCoverageEnvelope } from "./coverage";

// A fake Metabase 66 whose graph for one app holds six questions, two metrics, four segments, two
// measures and ten transforms, nine of them under sixteen tests whose newest runs passed, failed,
// errored or never happened. The graph is a fixture: the command reads `nodes` only.

const MB_URL = "https://mb.example.com";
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
  [`/api/ee/dependencies/graph?type=data-app&id=${String(APP_ID)}`]: { nodes: NODES, edges: EDGES },
  "/api/ee/transform-test": FAKE_TESTS.map(wireTest),
  "/api/ee/card-test?include-archived=true": [],
  "/api/ee/segment-test?include-archived=true": [],
  "/api/ee/measure-test?include-archived=true": [],
  "/api/ee/action-test?include-archived=true": [],
};

const FORBIDDEN_STATUS = 403;
const NOT_FOUND_STATUS = 404;

type Routes = Readonly<Record<string, unknown>>;
// A path answered with this status instead of 200, with its body from the routes.
type Statuses = Readonly<Record<string, number>>;

const GRAPH_PATH = `/api/ee/dependencies/graph?type=data-app&id=${String(APP_ID)}`;
const APP_NODE = node("data-app", APP_ID, { name: APP.name, slug: APP.slug });

function graphRoutes(nodes: readonly DependencyNode[], lists: Routes): Routes {
  return { ...ROUTES, [GRAPH_PATH]: { nodes, edges: [] }, ...lists };
}

// A transform test never run, named and numbered apart from its place in the list.
function namedTest(id: number, transformId: number, name: string) {
  return { ...wireTest({ transformId, status: NEVER }, 0), id, entity_id: `e-${id}`, name };
}

const ORDERS_TRANSFORM_ID = 1;
const ORDERS_MODEL_ID = 5;
const QUERY_ACTION_ID = 6;
const IMPLICIT_ACTION_ID = 7;

// A transform whose tests the server lists out of name order, a model, a query action and an
// implicit action.
const MIXED_ROUTES = graphRoutes(
  [
    APP_NODE,
    node("transform", ORDERS_TRANSFORM_ID, { name: "orders_daily" }),
    node("card", ORDERS_MODEL_ID, { name: "orders", type: "model" }),
    node("action", QUERY_ACTION_ID, { name: "Archive an order", type: "query" }),
    node("action", IMPLICIT_ACTION_ID, { name: "Update an order", type: "implicit" }),
  ],
  {
    "/api/ee/transform-test": [
      namedTest(12, ORDERS_TRANSFORM_ID, "case 10"),
      namedTest(11, ORDERS_TRANSFORM_ID, "case 9"),
      namedTest(13, ORDERS_TRANSFORM_ID, "b"),
    ],
  },
);

// Enough transforms, each with one test, that the rows pass the default --max-bytes cap.
const LARGE_APP_TRANSFORMS = 200;
const LARGE_APP_ID_BASE = 1000;

const ROOT_REF = `data-app:${APP_ID}`;
const SCOPE = { type: "data-app", id: APP_ID, name: APP.name, slug: APP.slug };

// The graph with the app's own node renamed.
function appNamed(name: string): Routes {
  return {
    ...ROUTES,
    [GRAPH_PATH]: {
      nodes: [{ ...APP_NODE, data: { ...APP_NODE.data, name } }, ...NODES.slice(1)],
      edges: EDGES,
    },
  };
}

// An app name a server can send at any length, longer than the cap the test asks for.
const SMALL_CAP = 2000;
const LONG_APP_NAME = "x".repeat(SMALL_CAP * 2);

const SUMMARY = {
  entities: { total: 24, covered: 9, uncovered: 15, passing: 5, failing: 3, unrun: 1 },
  tests: { total: 16, passed: 11, failed: 2, error: 1, timeout: 0, started: 0, "never-run": 2 },
  by_kind: {
    transform: { entities: 10, covered: 9, tests: 16 },
    metric: { entities: 2, covered: 0, tests: 0 },
    question: { entities: 6, covered: 0, tests: 0 },
    segment: { entities: 4, covered: 0, tests: 0 },
    measure: { entities: 2, covered: 0, tests: 0 },
  },
};

// Every row in report order: by kind, then by name.
const ROW_REFS = [
  ...TRANSFORMS.map((_t, i) => `transform:${TRANSFORM_ID_BASE + i}`),
  ...METRICS.map((_m, i) => `card:${METRIC_ID_BASE + i}`),
  ...QUESTIONS.map((_q, i) => `card:${QUESTION_ID_BASE + i}`),
  "segment:32",
  "segment:30",
  "segment:31",
  "segment:33",
  ...MEASURES.map((_m, i) => `measure:${MEASURE_ID_BASE + i}`),
];

// Answers each request from the routes by path and query, and records it as `<method> <path>`.
function stubMetabase(requests: string[], routes: Routes, statuses: Statuses): void {
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const path = `${url.pathname}${url.search}`;
    requests.push(`${init?.method ?? "GET"} ${path}`);
    const body = routes[path];
    return body === undefined ? routeMissingResponse() : jsonResponse(body, statuses[path]);
  });
}

describe("test coverage command against a fake Project Linter", () => {
  let home: TempConfigHome;
  let requests: string[];
  let stdout: string;
  let stderr: string;
  let previousExitCode: typeof process.exitCode;

  function serve(routes: Routes, statuses: Statuses = {}): void {
    requests = [];
    stubMetabase(requests, routes, statuses);
  }

  beforeEach(() => {
    home = setupTempConfigHome();
    serve(ROUTES);
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    stdout = "";
    stderr = "";
    process.env["MB_URL"] = MB_URL;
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

  afterEach(() => {
    delete process.env["MB_VERBOSE"];
    process.exitCode = previousExitCode;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  async function coverage(flags: string[] = []): Promise<z.infer<typeof TestCoverageEnvelope>> {
    await runCommand(coverageCommand, { rawArgs: ["--id", ROOT_REF, "--json", ...flags] });
    expect(stderr).toBe("");
    return parseJson(stdout, TestCoverageEnvelope);
  }

  async function coverageText(): Promise<string[]> {
    await runCommand(coverageCommand, { rawArgs: ["--id", ROOT_REF, "--format", "text"] });
    expect(stderr).toBe("");
    return stdout.split("\n");
  }

  it("counts every entity behind the app, and the transform tests the server holds for them", async () => {
    const { data, ...envelope } = await coverage();

    expect(envelope).toEqual({
      returned: 24,
      offset: 0,
      total: 24,
      has_more: false,
      next_offset: null,
      scope: SCOPE,
      summary: SUMMARY,
    });
    expect(data.map((row) => row.ref)).toEqual(ROW_REFS);
  });

  it("reads every type's test list before the graph, and nothing per entity", async () => {
    await coverage();

    expect(requests.slice(0, -1).toSorted()).toEqual([
      "GET /api/ee/action-test?include-archived=true",
      "GET /api/ee/card-test?include-archived=true",
      "GET /api/ee/measure-test?include-archived=true",
      "GET /api/ee/segment-test?include-archived=true",
      "GET /api/ee/transform-test",
      "GET /api/session/properties",
    ]);
    expect(requests.slice(-1)).toEqual([`GET ${GRAPH_PATH}`]);
  });

  it("reports a transform with each test's newest run, a never-run one included", async () => {
    const { data } = await coverage();

    expect(data.find((row) => row.name === "int_linear_source_health")).toEqual({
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

  it("carries each test's body under --full, as mb test get --full prints it", async () => {
    await runCommand(coverageCommand, {
      rawArgs: ["--id", ROOT_REF, "--json", "--full", "--limit", "1"],
    });

    expect(stderr).toBe("");
    const listed = parseJson(stdout, z.object({ data: z.array(z.unknown()) }));
    expect(listed.data).toEqual([
      {
        ref: "transform:100",
        type: "transform",
        kind: "transform",
        id: 100,
        name: "cfg_linear_lint_rule",
        status: "passing",
        test_count: 1,
        tests: [
          {
            ref: "transform-test:500",
            ...wireTest({ transformId: 100, status: "passed" }, 0),
            status: "passed",
            last_run_id: 900,
            last_run_at: "2026-12-10T09:00:00Z",
          },
        ],
      },
    ]);
  });

  it("pages the rows with --limit and --offset, and counts every row in the summary", async () => {
    const { data, ...envelope } = await coverage(["--limit", "2", "--offset", "1"]);

    expect(envelope).toEqual({
      returned: 2,
      offset: 1,
      limit: 2,
      total: 24,
      has_more: true,
      next_offset: 3,
      scope: SCOPE,
      summary: SUMMARY,
    });
    expect(data.map((row) => row.ref)).toEqual(ROW_REFS.slice(1, 3));
  });

  it("cuts the rows of a large app to the default byte cap, keeping the summary and a resumption point", async () => {
    const transformIds = Array.from(
      { length: LARGE_APP_TRANSFORMS },
      (_, i) => LARGE_APP_ID_BASE + i,
    );
    serve(
      graphRoutes(
        [APP_NODE, ...transformIds.map((id) => node("transform", id, { name: `t_${String(id)}` }))],
        {
          "/api/ee/transform-test": transformIds.map((transformId, i) =>
            wireTest({ transformId, status: "passed" }, i),
          ),
        },
      ),
    );

    await runCommand(coverageCommand, { rawArgs: ["--id", ROOT_REF, "--json"] });

    expect(process.exitCode).toBeUndefined();
    const { data, truncated, ...envelope } = parseJson(stdout, TestCoverageEnvelope);
    expect({ ...envelope, truncated: truncated?.reason }).toEqual({
      returned: data.length,
      offset: 0,
      total: LARGE_APP_TRANSFORMS,
      has_more: true,
      next_offset: data.length,
      truncated: "max_bytes",
      scope: SCOPE,
      summary: {
        entities: {
          total: LARGE_APP_TRANSFORMS,
          covered: LARGE_APP_TRANSFORMS,
          uncovered: 0,
          passing: LARGE_APP_TRANSFORMS,
          failing: 0,
          unrun: 0,
        },
        tests: {
          total: LARGE_APP_TRANSFORMS,
          passed: LARGE_APP_TRANSFORMS,
          failed: 0,
          error: 0,
          timeout: 0,
          started: 0,
          "never-run": 0,
        },
        by_kind: {
          transform: {
            entities: LARGE_APP_TRANSFORMS,
            covered: LARGE_APP_TRANSFORMS,
            tests: LARGE_APP_TRANSFORMS,
          },
        },
      },
    });
    expect(data.length).toBeGreaterThan(0);
  });

  it("keeps the counts beside one ref under --limit 1 --fields ref", async () => {
    await runCommand(coverageCommand, {
      rawArgs: ["--id", ROOT_REF, "--json", "--limit", "1", "--fields", "ref"],
    });

    expect(stderr).toBe("");
    expect(parseJson(stdout, z.unknown())).toEqual({
      returned: 1,
      offset: 0,
      limit: 1,
      total: 24,
      has_more: true,
      next_offset: 1,
      scope: SCOPE,
      summary: SUMMARY,
      data: [{ ref: "transform:100" }],
    });
  });

  it("prints the counts, the tests by status and the coverage per kind above the rows as text", async () => {
    const lines = await coverageText();

    expect(lines.slice(0, 3)).toEqual([
      "Project Linter (data-app:3): 9 of 24 entities covered: 5 passing, 3 failing, 1 unrun, 15 uncovered",
      "16 tests: 11 passed, 2 failed, 1 error, 2 never-run",
      "transform 9/10, metric 0/2, question 0/6, segment 0/4, measure 0/2",
    ]);
  });

  it("prints a row per entity, with the tests that did not pass by status", async () => {
    serve(MIXED_ROUTES);

    expect(await coverageText()).toEqual([
      "Project Linter (data-app:3): 1 of 3 entities covered: 1 unrun, 2 uncovered",
      "3 tests: 3 never-run",
      "transform 1/1, model 0/1, action 0/1",
      "┌───────────┬─────────────┬───────────┬──────────────────┬─────────────────┐",
      "│ Status    │ Entity      │ Kind      │ Name             │ Tests           │",
      "├───────────┼─────────────┼───────────┼──────────────────┼─────────────────┤",
      "│ unrun     │ transform:1 │ transform │ orders_daily     │ 3 (3 never-run) │",
      "├───────────┼─────────────┼───────────┼──────────────────┼─────────────────┤",
      "│ uncovered │ card:5      │ model     │ orders           │ 0               │",
      "├───────────┼─────────────┼───────────┼──────────────────┼─────────────────┤",
      "│ uncovered │ action:6    │ action    │ Archive an order │ 0               │",
      "└───────────┴─────────────┴───────────┴──────────────────┴─────────────────┘",
      "",
    ]);
  });

  it("prints the summary line alone for an app whose graph reaches no testable entity", async () => {
    serve(graphRoutes([APP_NODE], {}));

    expect(await coverageText()).toEqual([
      "Project Linter (data-app:3): 0 of 0 entities covered",
      "(no results)",
      "",
    ]);
  });

  it("prints no test counts for an app whose entities have no tests", async () => {
    serve(
      graphRoutes([APP_NODE, node("transform", ORDERS_TRANSFORM_ID, { name: "orders_daily" })], {
        "/api/ee/transform-test": [],
      }),
    );

    expect(await coverageText()).toEqual([
      "Project Linter (data-app:3): 0 of 1 entity covered: 1 uncovered",
      "transform 0/1",
      "┌───────────┬─────────────┬───────────┬──────────────┬───────┐",
      "│ Status    │ Entity      │ Kind      │ Name         │ Tests │",
      "├───────────┼─────────────┼───────────┼──────────────┼───────┤",
      "│ uncovered │ transform:1 │ transform │ orders_daily │ 0     │",
      "└───────────┴─────────────┴───────────┴──────────────┴───────┘",
      "",
    ]);
  });

  it("lists an entity's tests by name, with numbers by value, whatever the server's order", async () => {
    serve(MIXED_ROUTES);

    const { data } = await coverage();

    expect(data.find((row) => row.type === "transform")).toEqual({
      ref: "transform:1",
      type: "transform",
      kind: "transform",
      id: 1,
      name: "orders_daily",
      status: "unrun",
      test_count: 3,
      tests: [
        {
          ref: "transform-test:13",
          id: 13,
          name: "b",
          status: "never-run",
          last_run_id: null,
          last_run_at: null,
        },
        {
          ref: "transform-test:11",
          id: 11,
          name: "case 9",
          status: "never-run",
          last_run_id: null,
          last_run_at: null,
        },
        {
          ref: "transform-test:12",
          id: 12,
          name: "case 10",
          status: "never-run",
          last_run_id: null,
          last_run_at: null,
        },
      ],
    });
  });

  it("reports a model card as a model, and keeps a query action but not an implicit one", async () => {
    serve(MIXED_ROUTES);

    const { data } = await coverage();

    expect(data.filter((row) => row.type !== "transform")).toEqual([
      {
        ref: `card:${ORDERS_MODEL_ID}`,
        type: "card",
        kind: "model",
        id: ORDERS_MODEL_ID,
        name: "orders",
        status: "uncovered",
        test_count: 0,
        tests: [],
      },
      {
        ref: `action:${QUERY_ACTION_ID}`,
        type: "action",
        kind: "action",
        id: QUERY_ACTION_ID,
        name: "Archive an order",
        status: "uncovered",
        test_count: 0,
        tests: [],
      },
    ]);
  });

  it("fails with exit code 1 and prints no report when one test list is refused", async () => {
    const segmentTests = "/api/ee/segment-test?include-archived=true";
    serve(
      { ...ROUTES, [segmentTests]: "You don't have permissions to do that." },
      { [segmentTests]: FORBIDDEN_STATUS },
    );

    await runCommand(coverageCommand, { rawArgs: ["--id", ROOT_REF, "--json"] });

    expect(process.exitCode).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain(
      "The request was refused (403): the signed-in user is not allowed to do this.",
    );
  });

  it("fails with exit code 1 for an id no data app has, after the test lists", async () => {
    const unknownGraph = "/api/ee/dependencies/graph?type=data-app&id=99";
    serve({ ...ROUTES, [unknownGraph]: "Not found." }, { [unknownGraph]: NOT_FOUND_STATUS });

    await runCommand(coverageCommand, { rawArgs: ["--id", "data-app:99", "--json"] });

    expect(process.exitCode).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain(`Not found: GET ${unknownGraph}.`);
  });

  it("covers a card and what it reads, starting from the card", async () => {
    const cardId = QUESTION_ID_BASE;
    const cardGraph = `/api/ee/dependencies/graph?type=card&id=${String(cardId)}`;
    serve({
      ...ROUTES,
      [cardGraph]: {
        nodes: [
          node("card", cardId, { name: "findings", type: "question" }),
          node("table", TABLE_ID_BASE, { name: "mart_linear_project", display_name: "Mart" }),
          node("transform", TRANSFORM_ID_BASE, { name: "cfg_linear_lint_rule" }),
        ],
        edges: [],
      },
    });

    await runCommand(coverageCommand, { rawArgs: ["--id", `card:${cardId}`, "--json"] });

    expect(stderr).toBe("");
    const { data, ...envelope } = parseJson(stdout, TestCoverageEnvelope);

    expect(envelope).toEqual({
      returned: 2,
      offset: 0,
      total: 2,
      has_more: false,
      next_offset: null,
      scope: { type: "card", id: cardId, name: "findings" },
      summary: {
        entities: { total: 2, covered: 1, uncovered: 1, passing: 1, failing: 0, unrun: 0 },
        tests: { total: 1, passed: 1, failed: 0, error: 0, timeout: 0, started: 0, "never-run": 0 },
        by_kind: {
          transform: { entities: 1, covered: 1, tests: 1 },
          question: { entities: 1, covered: 0, tests: 0 },
        },
      },
    });
    expect(data.map((row) => [row.ref, row.status])).toEqual([
      [`transform:${TRANSFORM_ID_BASE}`, "passing"],
      [`card:${cardId}`, "uncovered"],
    ]);
  });

  it("escapes control characters of the app name on the summary line", async () => {
    serve(appNamed("A\u001b[31m\nFORGED"));

    const lines = await coverageText();

    expect(lines[0]).toBe(
      "A\\u001b[31m\\u000aFORGED (data-app:3): 9 of 24 entities covered: 5 passing, 3 failing, 1 unrun, 15 uncovered",
    );
  });

  it("refuses on a server without newest runs before reading the graph, as a capability refusal with no remedy", async () => {
    serve({ ...ROUTES, "/api/session/properties": { ...PROPERTIES, version: { tag: "v1.65.0" } } });
    process.env["MB_VERBOSE"] = "1";

    await runCommand(coverageCommand, { rawArgs: ["--id", ROOT_REF, "--json"] });

    expect(process.exitCode).toBe(2);
    expect(stdout).toBe("");
    expect(parseJson(stderr, z.unknown())).toEqual({
      ok: false,
      error: {
        category: "capability",
        code: "server.version-too-old",
        message:
          "This operation requires Metabase v66+ (this server is v1.65.0). Upgrade Metabase to use it.",
        exitCode: 2,
        remedies: [],
        detail: {
          reason: "version-too-old",
          detail:
            "This operation requires Metabase v66+ (this server is v1.65.0). Upgrade Metabase to use it.",
          feature: "dataTestRuns",
          since: 66,
          tokenFeature: "transforms-testing",
          serverVersion: "v1.65.0",
        },
      },
    });
    expect(requests).toEqual(["GET /api/session/properties"]);
  });

  it.each([
    ["text", ["--format", "text"]],
    ["JSON", ["--json"]],
  ])("refuses %s output whose root's name alone passes --max-bytes", async (_format, flags) => {
    serve(appNamed(LONG_APP_NAME));

    await runCommand(coverageCommand, {
      rawArgs: ["--id", ROOT_REF, "--max-bytes", String(SMALL_CAP), ...flags],
    });

    expect(process.exitCode).toBe(2);
    expect(stdout).toBe("");
    expect(stderr).toContain(
      `over the ${SMALL_CAP}-byte --max-bytes cap; raise the cap with --max-bytes <n>: the name of the entity the report starts from alone passes it`,
    );
  });

  it("refuses a call that names no entity before any request", async () => {
    const error = await thrownBy(() => runCommand(coverageCommand, { rawArgs: ["--json"] }));

    assert(error instanceof Error, "expected an Error");
    expect({ name: error.name, message: error.message }).toEqual({
      name: "CLIError",
      message: "Missing required argument: --id",
    });
    expect(requests).toEqual([]);
  });

  it("names the one untested transform as uncovered", async () => {
    const { data } = await coverage();

    expect(
      data
        .filter((row) => row.type === "transform" && row.status === "uncovered")
        .map((row) => row.ref),
    ).toEqual(["transform:101"]);
  });
});
