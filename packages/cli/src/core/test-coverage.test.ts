import { assert, describe, expect, it } from "vitest";

import type { DataTestRun, DataTestRunStatus } from "@metabase/client/domain/data-test";
import type { DependencyNode } from "@metabase/client/domain/dependency";
import { ResponseShapeError } from "@metabase/client/errors";
import { thrownBy } from "@metabase/client/testing/fetch-capture";

import { coverageReport, type EntityTest, testableEntities } from "./test-coverage";

function node(type: DependencyNode["type"], id: number, data: DependencyNode["data"]) {
  return { id, type, data, dependents_count: null } satisfies DependencyNode;
}

const APP = { id: 3, slug: "project-linter", name: "Project Linter" };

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

function transformTest(transformId: number, id: number, lastRun: DataTestRun | null): EntityTest {
  return {
    entity: { type: "transform", id: transformId },
    test: { id, name: `test ${id}`, last_run: lastRun },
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
});

describe("coverageReport", () => {
  const entities = testableEntities([
    node("transform", 1, { name: "a_passing" }),
    node("transform", 2, { name: "b_failing" }),
    node("transform", 3, { name: "c_unrun" }),
    node("transform", 4, { name: "d_uncovered" }),
    node("segment", 20, { name: "live_project" }),
  ]);

  it("rolls each entity up from its tests' newest runs: a failure outranks a missing run", () => {
    const tests = [
      transformTest(1, 101, run(1, 101, "passed")),
      transformTest(2, 102, run(2, 102, "passed")),
      transformTest(2, 103, run(3, 103, "timeout")),
      transformTest(2, 104, null),
      transformTest(3, 105, run(4, 105, "passed")),
      transformTest(3, 106, run(5, 106, "started")),
    ];

    const report = coverageReport(APP, entities, tests);

    expect(
      report.entities.map(({ ref, status, test_count }) => ({ ref, status, test_count })),
    ).toEqual([
      { ref: "transform:1", status: "passing", test_count: 1 },
      { ref: "transform:2", status: "failing", test_count: 3 },
      { ref: "transform:3", status: "unrun", test_count: 2 },
      { ref: "transform:4", status: "uncovered", test_count: 0 },
      { ref: "segment:20", status: "uncovered", test_count: 0 },
    ]);
  });

  it("reports each test by its ref and newest run, or as never run", () => {
    const tests = [transformTest(2, 103, run(3, 103, "error")), transformTest(2, 104, null)];

    const report = coverageReport(APP, entities, tests);

    expect(report.entities[1]).toEqual({
      ref: "transform:2",
      type: "transform",
      kind: "transform",
      id: 2,
      name: "b_failing",
      status: "failing",
      test_count: 2,
      tests: [
        {
          ref: "transform-test:103",
          id: 103,
          name: "test 103",
          status: "error",
          last_run_id: 3,
          last_run_at: "2026-12-03T00:00:00Z",
        },
        {
          ref: "transform-test:104",
          id: 104,
          name: "test 104",
          status: "never-run",
          last_run_id: null,
          last_run_at: null,
        },
      ],
    });
  });

  it("puts a test on the entity of its own type, not on another type's entity of the same id", () => {
    const sharedId = testableEntities([
      node("transform", 7, { name: "orders" }),
      node("card", 7, { name: "orders", type: "model" }),
    ]);
    const cardTest: EntityTest = {
      entity: { type: "card", id: 7 },
      test: { id: 70, name: "one row per order", last_run: null },
    };

    const report = coverageReport(APP, sharedId, [cardTest]);

    expect(report.entities.map(({ ref, test_count }) => ({ ref, test_count }))).toEqual([
      { ref: "transform:7", test_count: 0 },
      { ref: "card:7", test_count: 1 },
    ]);
    expect(report.entities[1]?.tests).toEqual([
      {
        ref: "card-test:70",
        id: 70,
        name: "one row per order",
        status: "never-run",
        last_run_id: null,
        last_run_at: null,
      },
    ]);
  });

  it("leaves out the tests of entities the app does not depend on", () => {
    const report = coverageReport(APP, entities, [transformTest(99, 199, run(1, 199, "failed"))]);

    expect(report.summary.tests).toBe(0);
  });

  it("counts entities covered and tests by their newest run, overall and per kind", () => {
    const tests = [
      transformTest(1, 101, run(1, 101, "passed")),
      transformTest(2, 102, run(2, 102, "failed")),
      transformTest(2, 103, run(3, 103, "error")),
      transformTest(3, 104, null),
      transformTest(3, 105, run(5, 105, "started")),
    ];

    expect(coverageReport(APP, entities, tests).summary).toEqual({
      entities: 5,
      covered: 3,
      uncovered: 2,
      tests: 5,
      passing: 1,
      failing: 2,
      unrun: 2,
      by_kind: {
        transform: { entities: 4, covered: 3, tests: 5 },
        segment: { entities: 1, covered: 0, tests: 0 },
      },
    });
  });
});
