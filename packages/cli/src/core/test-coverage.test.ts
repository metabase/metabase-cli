import { assert, describe, expect, it } from "vitest";

import type {
  DataTestRun,
  DataTestRunStatus,
  DataTestWithLastRun,
} from "@metabase/client/domain/data-test";
import type { DependencyNode } from "@metabase/client/domain/dependency";
import { ResponseShapeError } from "@metabase/client/errors";
import { thrownBy } from "@metabase/client/testing/fetch-capture";

import { coverageReport, coverageScope, type EntityTest, testableEntities } from "./test-coverage";

function node(type: DependencyNode["type"], id: number, data: DependencyNode["data"]) {
  return { id, type, data, dependents_count: null } satisfies DependencyNode;
}

const SCOPE = { type: "data-app" as const, id: 3, slug: "project-linter", name: "Project Linter" };

function run(id: number, testId: number, status: DataTestRunStatus): DataTestRun {
  return {
    id,
    test_type: "transform",
    test_id: testId,
    status,
    start_time: `2026-12-0${id}T00:00:00Z`,
    end_time: status === "started" ? null : `2026-12-0${id}T00:00:05Z`,
    initiated_by: 1,
    last_heartbeat: `2026-12-0${id}T00:00:05Z`,
  };
}

function savedTransformTest(
  transformId: number,
  id: number,
  lastRun: DataTestRun | null,
): DataTestWithLastRun<"transform"> {
  return {
    id,
    entity_id: `entity-of-test-${id}`,
    creator_id: 1,
    name: `test ${id}`,
    description: null,
    now: null,
    inputs: [],
    expectations: [{ type: "empty", name: "no rows", sql: "SELECT 1 WHERE 1 = 0" }],
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    transform_id: transformId,
    last_run: lastRun,
  };
}

function transformTest(transformId: number, id: number, lastRun: DataTestRun | null): EntityTest {
  return {
    entity: { type: "transform", id: transformId },
    test: savedTransformTest(transformId, id, lastRun),
  };
}

// A test as a report row carries it: the saved test with its ref and its newest run's status.
function reported({ entity, test }: EntityTest): object {
  const lastRun = test.last_run;
  return {
    ref: `${entity.type}-test:${test.id}`,
    ...test,
    status: lastRun === null ? "never-run" : lastRun.status,
    last_run_id: lastRun === null ? null : lastRun.id,
    last_run_at: lastRun === null ? null : lastRun.start_time,
  };
}

function transformRow(id: number, name: string, status: string, tests: EntityTest[]): object {
  return {
    ref: `transform:${id}`,
    type: "transform",
    kind: "transform",
    id,
    name,
    status,
    test_count: tests.length,
    tests: tests.map(reported),
  };
}

describe("testableEntities", () => {
  it("keeps the cards, transforms, segments, measures and query actions, in kind then name order", () => {
    const nodes = [
      node("data-app", 3, { name: "Project Linter", slug: "project-linter" }),
      node("table", 40, { name: "mart_linear_project", display_name: "Mart Linear Project" }),
      node("snippet", 41, { name: "a snippet" }),
      node("dashboard", 42, { name: "a dashboard" }),
      node("action", 50, { name: "Update a row", type: "implicit" }),
      node("action", 51, { name: "Archive a project", type: "query" }),
      node("measure", 30, { name: "open_findings" }),
      node("segment", 20, { name: "live_project" }),
      node("card", 12, { name: "liveProjects", type: "question" }),
      node("card", 11, { name: "findings", type: "question" }),
      node("card", 13, { name: "lint_compliance_rate", type: "metric" }),
      node("card", 14, { name: "projects", type: "model" }),
      node("transform", 2, { name: "stg_linear_project" }),
      node("transform", 1, { name: "mart_linear_project" }),
    ];

    expect(testableEntities(nodes)).toEqual([
      { type: "transform", kind: "transform", id: 1, name: "mart_linear_project" },
      { type: "transform", kind: "transform", id: 2, name: "stg_linear_project" },
      { type: "card", kind: "model", id: 14, name: "projects" },
      { type: "card", kind: "metric", id: 13, name: "lint_compliance_rate" },
      { type: "card", kind: "question", id: 11, name: "findings" },
      { type: "card", kind: "question", id: 12, name: "liveProjects" },
      { type: "segment", kind: "segment", id: 20, name: "live_project" },
      { type: "measure", kind: "measure", id: 30, name: "open_findings" },
      { type: "action", kind: "action", id: 51, name: "Archive a project" },
    ]);
  });

  it("refuses a card node that does not say which kind of card it is", async () => {
    const error = await thrownBy(async () => testableEntities([node("card", 12, { name: "x" })]));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.message).toBe("Dependency graph from Metabase has card 12 without its card type.");
  });

  it("refuses a node without a name", async () => {
    const error = await thrownBy(async () => testableEntities([node("segment", 20, {})]));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.message).toBe("Dependency graph from Metabase has segment 20 without its name.");
  });
});

describe("coverageReport", () => {
  const entities = testableEntities([
    node("transform", 1, { name: "a_passing" }),
    node("transform", 2, { name: "b_failing" }),
    node("transform", 3, { name: "c_unrun" }),
    node("transform", 4, { name: "d_uncovered" }),
    node("segment", 20, { name: "live_project" }),
  ]);
  const UNCOVERED_SEGMENT = {
    ref: "segment:20",
    type: "segment",
    kind: "segment",
    id: 20,
    name: "live_project",
    status: "uncovered",
    test_count: 0,
    tests: [],
  };

  it("rolls each entity up from its tests' newest runs: a failure outranks a missing run", () => {
    const passing = [transformTest(1, 101, run(1, 101, "passed"))];
    const failing = [
      transformTest(2, 102, run(2, 102, "passed")),
      transformTest(2, 103, run(3, 103, "timeout")),
      transformTest(2, 104, null),
    ];
    const unrun = [
      transformTest(3, 105, run(4, 105, "passed")),
      transformTest(3, 106, run(5, 106, "started")),
    ];

    const report = coverageReport(SCOPE, entities, [...passing, ...failing, ...unrun]);

    expect(report.rows).toEqual([
      transformRow(1, "a_passing", "passing", passing),
      transformRow(2, "b_failing", "failing", failing),
      transformRow(3, "c_unrun", "unrun", unrun),
      transformRow(4, "d_uncovered", "uncovered", []),
      UNCOVERED_SEGMENT,
    ]);
  });

  it("attaches the test of an entity in the app and leaves out the test of an entity outside it", () => {
    const inside = transformTest(1, 101, run(1, 101, "passed"));
    const outside = transformTest(99, 199, run(2, 199, "failed"));

    const report = coverageReport(SCOPE, entities, [inside, outside]);

    expect(report.rows).toEqual([
      transformRow(1, "a_passing", "passing", [inside]),
      transformRow(2, "b_failing", "uncovered", []),
      transformRow(3, "c_unrun", "uncovered", []),
      transformRow(4, "d_uncovered", "uncovered", []),
      UNCOVERED_SEGMENT,
    ]);
  });

  it("puts a test on the entity of its own type, not on another type's entity of the same id", () => {
    const sharedId = testableEntities([
      node("transform", 7, { name: "orders" }),
      node("card", 7, { name: "orders", type: "model" }),
    ]);
    const cardTest: EntityTest = {
      entity: { type: "card", id: 7 },
      test: { ...savedTransformTest(7, 70, null), name: "one row per order" },
    };

    const report = coverageReport(SCOPE, sharedId, [cardTest]);

    expect(report.rows).toEqual([
      transformRow(7, "orders", "uncovered", []),
      {
        ref: "card:7",
        type: "card",
        kind: "model",
        id: 7,
        name: "orders",
        status: "unrun",
        test_count: 1,
        tests: [reported(cardTest)],
      },
    ]);
  });

  it("counts entities by their status, tests by their newest run, and both per kind", () => {
    const tests = [
      transformTest(1, 101, run(1, 101, "passed")),
      transformTest(2, 102, run(2, 102, "failed")),
      transformTest(2, 103, run(3, 103, "error")),
      transformTest(3, 104, null),
      transformTest(3, 105, run(5, 105, "started")),
    ];

    const report = coverageReport(SCOPE, entities, tests);

    expect({ scope: report.scope, summary: report.summary }).toEqual({
      scope: SCOPE,
      summary: {
        entities: { total: 5, covered: 3, uncovered: 2, passing: 1, failing: 1, unrun: 1 },
        tests: {
          total: 5,
          passed: 1,
          failed: 1,
          error: 1,
          timeout: 0,
          started: 1,
          "never-run": 1,
        },
        by_kind: {
          transform: { entities: 4, covered: 3, tests: 5 },
          segment: { entities: 1, covered: 0, tests: 0 },
        },
      },
    });
  });

  it("counts failing entities, not failing tests, under the entity status words", () => {
    const tests = [
      transformTest(2, 102, run(2, 102, "failed")),
      transformTest(2, 103, run(3, 103, "failed")),
    ];

    const { summary } = coverageReport(SCOPE, entities, tests);

    expect({ entities: summary.entities, tests: summary.tests }).toEqual({
      entities: { total: 5, covered: 1, uncovered: 4, passing: 0, failing: 1, unrun: 0 },
      tests: {
        total: 2,
        passed: 0,
        failed: 2,
        error: 0,
        timeout: 0,
        started: 0,
        "never-run": 0,
      },
    });
  });
});

describe("coverageScope", () => {
  it("names a data app by its id, name and slug, from its own node", () => {
    const nodes = [
      node("data-app", 3, { name: "Project Linter", slug: "project-linter" }),
      node("card", 11, { name: "findings", type: "question" }),
    ];

    expect(coverageScope({ type: "data-app", id: 3 }, nodes)).toEqual(SCOPE);
  });

  it("names any other entity by its id and name", () => {
    const nodes = [node("card", 11, { name: "findings", type: "question" })];

    expect(coverageScope({ type: "card", id: 11 }, nodes)).toEqual({
      type: "card",
      id: 11,
      name: "findings",
    });
  });

  it("refuses a graph without the node it starts from", async () => {
    const error = await thrownBy(async () => coverageScope({ type: "card", id: 11 }, []));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.message).toBe(
      "Dependency graph from Metabase has no node for card 11, which it starts from.",
    );
  });
});
