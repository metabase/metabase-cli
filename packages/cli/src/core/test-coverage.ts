import { z } from "zod";

import { CardType } from "@metabase/client/domain/card";
import { DataAppSummary } from "@metabase/client/domain/data-app";
import {
  DataTestRunStatus,
  DataTestType,
  type DataTestWithLastRun,
} from "@metabase/client/domain/data-test";
import type { DependencyNode } from "@metabase/client/domain/dependency";
import { ResponseShapeError } from "@metabase/client/errors";

import { type DataTestRef, entityRefText, testRefText } from "./data-test";

// What an entity is to a person: a card by its own type, any other entity by its test type. The
// order is the report's.
export const CoverageKind = z.enum([
  "transform",
  "model",
  "metric",
  "question",
  "segment",
  "measure",
  "action",
]);
export type CoverageKind = z.infer<typeof CoverageKind>;

const NEVER_RUN = "never-run";

const CoverageTestStatus = z
  .enum([...DataTestRunStatus.options, NEVER_RUN])
  .describe(
    `The status of the test's newest run (\`started\` while it runs), or \`${NEVER_RUN}\` for a test with no run.`,
  );
type CoverageTestStatus = z.infer<typeof CoverageTestStatus>;

const FAILING_STATUSES: ReadonlySet<CoverageTestStatus> = new Set(["failed", "error", "timeout"]);
const UNRUN_STATUSES: ReadonlySet<CoverageTestStatus> = new Set([NEVER_RUN, "started"]);

const CoverageEntityStatus = z
  .enum(["uncovered", "failing", "unrun", "passing"])
  .describe(
    "`uncovered`: no test. `failing`: a test's newest run failed, errored or timed out. `unrun`: otherwise, a test never ran or its newest run has not finished. `passing`: every test's newest run passed.",
  );
type CoverageEntityStatus = z.infer<typeof CoverageEntityStatus>;

const count = z.number().int().nonnegative();

const CoverageTest = z
  .object({
    ref: z.string().describe("The test as `mb test run --id` and `mb test get --id` take it."),
    id: z.number().int(),
    name: z.string(),
    status: CoverageTestStatus,
    last_run_id: z
      .number()
      .int()
      .nullable()
      .describe("The newest run, for `mb test get-run`; null for a test never run."),
    last_run_at: z.string().nullable().describe("When the newest run started."),
  })
  .strip();
type CoverageTest = z.infer<typeof CoverageTest>;

export const CoverageEntity = z
  .object({
    ref: z
      .string()
      .describe("The entity as `mb test create --id` and `mb test list --id` take it."),
    type: DataTestType,
    kind: CoverageKind,
    id: z.number().int(),
    name: z.string(),
    status: CoverageEntityStatus,
    test_count: count,
    tests: z.array(CoverageTest),
  })
  .strip();
export type CoverageEntity = z.infer<typeof CoverageEntity>;

const CoverageKindCounts = z.object({ entities: count, covered: count, tests: count }).strip();

const CoverageSummary = z
  .object({
    entities: count,
    covered: count.describe("Entities with at least one test."),
    uncovered: count,
    tests: count,
    passing: count.describe("Tests whose newest run passed."),
    failing: count.describe("Tests whose newest run failed, errored or timed out."),
    unrun: count.describe("Tests never run, or whose newest run has not finished."),
    by_kind: z.partialRecord(CoverageKind, CoverageKindCounts),
  })
  .strip();
type CoverageSummary = z.infer<typeof CoverageSummary>;

const CoverageApp = DataAppSummary.pick({ id: true, slug: true, name: true }).strip();
type CoverageApp = z.infer<typeof CoverageApp>;

export const TestCoverage = z
  .object({
    app: CoverageApp,
    summary: CoverageSummary,
    entities: z.array(CoverageEntity),
  })
  .strip();
export type TestCoverage = z.infer<typeof TestCoverage>;

type TestableEntity = Pick<CoverageEntity, "type" | "kind" | "id" | "name">;

// A saved test, by the entity it tests.
export interface EntityTest {
  entity: DataTestRef;
  test: Pick<DataTestWithLastRun, "id" | "name" | "last_run">;
}

function malformedNode(node: DependencyNode, missing: string): ResponseShapeError {
  return new ResponseShapeError(
    `Dependency graph from Metabase has ${node.type} ${node.id} without its ${missing}.`,
    { kind: "decoded", source: "dependency graph nodes", value: `${node.type}:${node.id}` },
  );
}

function entityKind(type: DataTestType, node: DependencyNode): CoverageKind {
  if (type !== "card") {
    return type;
  }
  const cardType = CardType.safeParse(node.data.type);
  if (!cardType.success) {
    throw malformedNode(node, "card type");
  }
  return cardType.data;
}

function testableEntity(node: DependencyNode): TestableEntity | null {
  const type = DataTestType.safeParse(node.type);
  // The server tests a query action only, so an implicit one can never be covered.
  if (!type.success || (type.data === "action" && node.data.type === "implicit")) {
    return null;
  }
  const name = node.data.name;
  if (name === null || name === undefined) {
    throw malformedNode(node, "name");
  }
  return { type: type.data, kind: entityKind(type.data, node), id: node.id, name };
}

const KIND_ORDER: readonly CoverageKind[] = CoverageKind.options;

// A fixed locale, so the order is the same on every machine.
const NAME_LOCALE = "en";

// Numbers within a name sort by value, so `case 9` comes before `case 10`.
function byName(a: string, b: string): number {
  return a.localeCompare(b, NAME_LOCALE, { numeric: true });
}

function byKindThenName(a: TestableEntity, b: TestableEntity): number {
  const kind = KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);
  return kind !== 0 ? kind : byName(a.name, b.name) || a.id - b.id;
}

/**
 * The nodes of a dependency graph whose type a data test covers, implicit actions left out, in
 * report order. A Python transform is kept, since a node does not say a transform's source type.
 */
export function testableEntities(nodes: readonly DependencyNode[]): TestableEntity[] {
  return nodes
    .map(testableEntity)
    .filter((entity) => entity !== null)
    .toSorted(byKindThenName);
}

function coverageTest(type: DataTestType, { test }: EntityTest): CoverageTest {
  const run = test.last_run;
  return {
    ref: testRefText({ type, id: test.id }),
    id: test.id,
    name: test.name,
    status: run === null ? NEVER_RUN : run.status,
    last_run_id: run === null ? null : run.id,
    last_run_at: run === null ? null : run.start_time,
  };
}

function entityStatus(tests: readonly CoverageTest[]): CoverageEntityStatus {
  if (tests.length === 0) {
    return "uncovered";
  }
  if (tests.some((test) => FAILING_STATUSES.has(test.status))) {
    return "failing";
  }
  if (tests.some((test) => UNRUN_STATUSES.has(test.status))) {
    return "unrun";
  }
  return "passing";
}

function byNameThenId(a: CoverageTest, b: CoverageTest): number {
  return byName(a.name, b.name) || a.id - b.id;
}

function testsByEntity(tests: readonly EntityTest[]): Map<string, EntityTest[]> {
  const groups = new Map<string, EntityTest[]>();
  for (const test of tests) {
    const ref = entityRefText(test.entity);
    groups.set(ref, [...(groups.get(ref) ?? []), test]);
  }
  return groups;
}

function coverageEntity(entity: TestableEntity, tests: readonly EntityTest[]): CoverageEntity {
  const covering = tests.map((test) => coverageTest(entity.type, test)).toSorted(byNameThenId);
  return {
    ref: entityRefText(entity),
    ...entity,
    status: entityStatus(covering),
    test_count: covering.length,
    tests: covering,
  };
}

function testsWith(
  entities: readonly CoverageEntity[],
  statuses: ReadonlySet<CoverageTestStatus>,
): number {
  return entities.flatMap((entity) => entity.tests).filter((test) => statuses.has(test.status))
    .length;
}

function kindCounts(entities: readonly CoverageEntity[]): CoverageSummary["by_kind"] {
  const counts: CoverageSummary["by_kind"] = {};
  for (const entity of entities) {
    const kind = counts[entity.kind] ?? { entities: 0, covered: 0, tests: 0 };
    counts[entity.kind] = {
      entities: kind.entities + 1,
      covered: kind.covered + (entity.test_count > 0 ? 1 : 0),
      tests: kind.tests + entity.test_count,
    };
  }
  return counts;
}

function summary(entities: readonly CoverageEntity[]): CoverageSummary {
  const covered = entities.filter((entity) => entity.test_count > 0).length;
  return {
    entities: entities.length,
    covered,
    uncovered: entities.length - covered,
    tests: entities.reduce((total, entity) => total + entity.test_count, 0),
    passing: testsWith(entities, new Set(["passed"])),
    failing: testsWith(entities, FAILING_STATUSES),
    unrun: testsWith(entities, UNRUN_STATUSES),
    by_kind: kindCounts(entities),
  };
}

/**
 * The coverage of `app`: each of its `entities` with the `tests` that test it, and the counts. A
 * test of an entity outside `entities` is left out.
 */
export function coverageReport(
  app: CoverageApp,
  entities: readonly TestableEntity[],
  tests: readonly EntityTest[],
): TestCoverage {
  const grouped = testsByEntity(tests);
  const covered = entities.map((entity) =>
    coverageEntity(entity, grouped.get(entityRefText(entity)) ?? []),
  );
  return { app, summary: summary(covered), entities: covered };
}
