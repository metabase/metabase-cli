import { z } from "zod";

import { CardType } from "@metabase/client/domain/card";
import {
  DataTestRunStatus,
  DataTestType,
  type DataTestWithLastRun,
} from "@metabase/client/domain/data-test";
import { type DependencyNode, DependencyType } from "@metabase/client/domain/dependency";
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

// The saved test as `mb test get --full` prints it, which `--full` keeps, beside what the report adds.
type CoverageTestRow = DataTestWithLastRun & CoverageTest;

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
type CoverageEntity = z.infer<typeof CoverageEntity>;

export type CoverageRow = Omit<CoverageEntity, "tests"> & { tests: CoverageTestRow[] };

const CoverageCounts = z.object({ entities: count, covered: count, tests: count }).strip();
type CoverageCounts = z.infer<typeof CoverageCounts>;

const EntityCounts = z
  .object({
    total: count,
    covered: count.describe("Entities with at least one test."),
    uncovered: count,
    passing: count,
    failing: count,
    unrun: count,
  })
  .strip()
  .describe("The report's entities: all of them, those with a test, and each `status`.");
type EntityCounts = z.infer<typeof EntityCounts>;

const TestCounts = z
  .object({
    total: count,
    passed: count,
    failed: count,
    error: count,
    timeout: count,
    started: count,
    [NEVER_RUN]: count,
  })
  .strip()
  .describe("The tests of the report's entities, by their newest run's `status`.");
type TestCounts = z.infer<typeof TestCounts>;

export const CoverageSummary = z
  .object({
    entities: EntityCounts,
    tests: TestCounts,
    by_kind: z.partialRecord(CoverageKind, CoverageCounts),
  })
  .strip()
  .describe("Counted over every entity, whatever window `data` holds.");
type CoverageSummary = z.infer<typeof CoverageSummary>;

const DataAppScope = z
  .object({ type: z.literal("data-app"), id: z.number().int(), name: z.string(), slug: z.string() })
  .strip();

const EntityScope = z
  .object({ type: DependencyType.exclude(["data-app"]), id: z.number().int(), name: z.string() })
  .strip();

export const CoverageScope = z
  .union([DataAppScope, EntityScope])
  .describe(
    "The entity whose dependencies the report covers: its type, id and name, and a data app's slug.",
  );
type CoverageScope = z.infer<typeof CoverageScope>;

// The entity a report starts from, of any type the dependency graph takes.
export interface CoverageRoot {
  type: DependencyType;
  id: number;
}

export interface TestCoverage {
  scope: CoverageScope;
  summary: CoverageSummary;
  rows: CoverageRow[];
}

type TestableEntity = Pick<CoverageEntity, "type" | "kind" | "id" | "name">;

export interface EntityTest {
  entity: DataTestRef;
  test: DataTestWithLastRun;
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

function nodeName(node: DependencyNode): string {
  const name = node.data.name;
  if (name === null || name === undefined) {
    throw malformedNode(node, "name");
  }
  return name;
}

function testableEntity(node: DependencyNode): TestableEntity | null {
  const type = DataTestType.safeParse(node.type);
  // The server tests a query action only, so an implicit one can never be covered.
  if (!type.success || (type.data === "action" && node.data.type === "implicit")) {
    return null;
  }
  return { type: type.data, kind: entityKind(type.data, node), id: node.id, name: nodeName(node) };
}

/** The scope of a report on `root`, read from the root's own node in the graph's `nodes`. */
export function coverageScope(root: CoverageRoot, nodes: readonly DependencyNode[]): CoverageScope {
  const node = nodes.find((candidate) => candidate.type === root.type && candidate.id === root.id);
  if (node === undefined) {
    throw new ResponseShapeError(
      `Dependency graph from Metabase has no node for ${root.type} ${root.id}, which it starts from.`,
      { kind: "decoded", source: "dependency graph nodes", value: `${root.type}:${root.id}` },
    );
  }
  const name = nodeName(node);
  if (node.type !== "data-app") {
    return { type: node.type, id: node.id, name };
  }
  const slug = node.data.slug;
  if (slug === null || slug === undefined) {
    throw malformedNode(node, "slug");
  }
  return { type: node.type, id: node.id, name, slug };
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

function coverageTest(type: DataTestType, { test }: EntityTest): CoverageTestRow {
  const run = test.last_run;
  return {
    ref: testRefText({ type, id: test.id }),
    ...test,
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

function coverageRow(entity: TestableEntity, tests: readonly EntityTest[]): CoverageRow {
  const covering = tests.map((test) => coverageTest(entity.type, test)).toSorted(byNameThenId);
  return {
    ref: entityRefText(entity),
    ...entity,
    status: entityStatus(covering),
    test_count: covering.length,
    tests: covering,
  };
}

function counts(rows: readonly CoverageRow[]): CoverageCounts {
  return {
    entities: rows.length,
    covered: rows.filter((row) => row.test_count > 0).length,
    tests: rows.reduce((total, row) => total + row.test_count, 0),
  };
}

function entityCounts(rows: readonly CoverageRow[]): EntityCounts {
  const all = counts(rows);
  const withStatus = (status: CoverageEntityStatus): number =>
    rows.filter((row) => row.status === status).length;
  return {
    total: all.entities,
    covered: all.covered,
    uncovered: withStatus("uncovered"),
    passing: withStatus("passing"),
    failing: withStatus("failing"),
    unrun: withStatus("unrun"),
  };
}

function testCounts(rows: readonly CoverageRow[]): TestCounts {
  const tallies: TestCounts = {
    total: 0,
    passed: 0,
    failed: 0,
    error: 0,
    timeout: 0,
    started: 0,
    [NEVER_RUN]: 0,
  };
  for (const test of rows.flatMap((row) => row.tests)) {
    tallies.total += 1;
    tallies[test.status] += 1;
  }
  return tallies;
}

function summary(rows: readonly CoverageRow[]): CoverageSummary {
  const byKind: CoverageSummary["by_kind"] = {};
  for (const kind of KIND_ORDER) {
    const ofKind = rows.filter((row) => row.kind === kind);
    if (ofKind.length > 0) {
      byKind[kind] = counts(ofKind);
    }
  }
  return { entities: entityCounts(rows), tests: testCounts(rows), by_kind: byKind };
}

/**
 * The coverage of `scope`: each of the `entities` it depends on with the `tests` that test it, and
 * the counts. A test of an entity outside `entities` is left out.
 */
export function coverageReport(
  scope: CoverageScope,
  entities: readonly TestableEntity[],
  tests: readonly EntityTest[],
): TestCoverage {
  const grouped = testsByEntity(tests);
  const rows = entities.map((entity) =>
    coverageRow(entity, grouped.get(entityRefText(entity)) ?? []),
  );
  return { scope, summary: summary(rows), rows };
}
