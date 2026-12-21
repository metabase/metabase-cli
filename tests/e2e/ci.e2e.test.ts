import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, assert, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { Card } from "@metabase/client/domain/card";
import { DataAction } from "@metabase/client/domain/data-action";
import {
  DataTestCompact,
  DataTestRunResult,
  type DataTestType,
} from "@metabase/client/domain/data-test";
import { Measure } from "@metabase/client/domain/measure";
import { Segment } from "@metabase/client/domain/segment";
import { TestFixture } from "@metabase/client/domain/test-fixture";
import type { TransformCreateInput } from "@metabase/client/domain/transform";
import { parseJson } from "@metabase/client/json";

import { CiEvent } from "../../packages/cli/src/core/ci-events";
import { type TempGitRepo, createTempGitRepo } from "../../packages/cli/src/runtime/temp-git-repo";
import {
  allowActionTests,
  ONE_RENAMED_RESULT,
  ONE_RENAMED_TEST,
  RENAME_CUSTOMER_ACTION,
} from "./action-test-fixtures";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import {
  NO_NEGATIVE_TOTALS_TEST,
  ORDER_TOTALS_CARD,
  ORDER_TOTALS_INPUTS,
} from "./card-test-fixtures";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import {
  POSITIVE_ID_COUNT_MEASURE,
  TWO_POSITIVE_IDS_RESULT,
  TWO_POSITIVE_IDS_TEST,
} from "./measure-test-fixtures";
import { type RunCliResult, cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import {
  ONLY_POSITIVE_IDS_RESULT,
  ONLY_POSITIVE_IDS_TEST,
  POSITIVE_ID_SEGMENT,
} from "./segment-test-fixtures";
import { requirementFailure, requireServer, requireServerWithout } from "./server-gate";

const TRANSFORM_ID = "7JwIkkAG-06-nsl4jzsaq";
const ANY_ENVELOPE = { job: expect.any(String), at: expect.any(String) };

const lintGap = requirementFailure(["lintReport"]);
const LINT_CHECKS = lintGap === null ? 1 : 0;

function sequenced(bodies: readonly object[], firstSeq: number): unknown[] {
  return bodies.map((body, index) => ({ ...ANY_ENVELOPE, ...body, seq: firstSeq + index }));
}

// The lint stage on this stack: a clean check of the instance's entities, or, on a stack
// without the lint report, a skip that passes the stage.
function lintStage(): object[] {
  const start = { type: "stage.start", stage: "lint" };
  if (lintGap === null) {
    return [
      start,
      {
        type: "check.result",
        stage: "lint",
        check: { kind: "broken-refs", id: "instance", label: "Entities on the instance" },
        verdict: "passed",
        warnings: [],
        ms: expect.any(Number),
        detail: { errors: 0, warnings: 0, entities: 0 },
      },
      { type: "stage.end", stage: "lint", status: "passed", stopped: null, skipped: null },
    ];
  }
  return [
    start,
    {
      type: "stage.end",
      stage: "lint",
      status: "passed",
      stopped: null,
      skipped: { code: "ci.lint-unsupported", message: lintGap.detail },
    },
  ];
}

function testYaml(transformEntityId: string): string {
  return `entity_id: aRvM7DLesF1fOV4kRHidq\ntransform_id: ${transformEntityId}\nexpectations:\n- name: e\n  type: empty\nserdes/meta:\n- model: TransformTest\n`;
}

const tempDirs: string[] = [];
let repo: TempGitRepo;
let bootstrap: E2EBootstrap;

beforeAll(async () => {
  bootstrap = await readBootstrap();
});

beforeEach(async () => {
  repo = await createTempGitRepo();
});

afterEach(async () => {
  await repo.remove();
  await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
});

async function configHome(): Promise<string> {
  const dir = await mkTempConfigHome();
  tempDirs.push(dir);
  return dir;
}

async function mb(args: string[], stdin?: string): Promise<RunCliResult> {
  return runCli({
    args,
    configHome: await configHome(),
    env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey },
    ...(stdin === undefined ? {} : { stdin }),
  });
}

function eventsOf(stdout: string): CiEvent[] {
  return stdout
    .trimEnd()
    .split("\n")
    .map((line) => parseJson(line, CiEvent));
}

const UNIT_FIRST_SEQ = 1 + lintStage().length;

function unitEvents(stdout: string): CiEvent[] {
  return eventsOf(stdout).filter((event) => "stage" in event && event.stage === "unit");
}

describe("ci e2e", () => {
  it("streams one event per line, and writes them to --results, starting the lint stage even for a job with nothing to check", async () => {
    const base = await repo.git("rev-parse", "HEAD");
    await repo.put(
      "transforms/draft.yaml",
      `name: Draft\nentity_id: ${TRANSFORM_ID}\nsource:\n  type: query\ntarget:\n  name: t\nserdes/meta:\n- model: Transform\n`,
    );
    const resultsPath = join(repo.path, "results.json");

    const result = await runCli({
      args: ["ci", "run", "--repo", repo.path, "--base", "main", "--results", resultsPath],
      configHome: await configHome(),
    });

    expect(result.exitCode, result.stderr).toBe(1);
    const events = eventsOf(result.stdout);
    expect(events).toEqual([
      {
        ...ANY_ENVELOPE,
        seq: 0,
        type: "job.start",
        v: 4,
        mode: "branch",
        snapshot: { base, head: base },
        checked: [],
        warnings: [
          {
            code: "no-content-changes",
            message: "the change touches no Metabase content files",
          },
          {
            code: "uncommitted-content",
            message:
              "1 content file has uncommitted changes, which CI does not see; it checks the committed version: transforms/draft.yaml",
          },
        ],
      },
      { ...ANY_ENVELOPE, seq: 1, type: "stage.start", stage: "lint" },
      {
        ...ANY_ENVELOPE,
        seq: 2,
        type: "stage.end",
        stage: "lint",
        status: "errored",
        stopped: {
          code: "ci.no-credential",
          message: expect.stringContaining(
            "no Metabase credential, so the lint report was not read",
          ),
        },
        skipped: null,
      },
      {
        ...ANY_ENVELOPE,
        seq: 3,
        type: "job.end",
        state: "errored",
        counts: { checks: 0, warnings: 2 },
      },
    ]);
    expect(parseJson(await readFile(resultsPath, "utf8"), z.array(CiEvent))).toEqual(events);
  });

  it("exits 2 with a config error when --base is not a commit", async () => {
    const result = await runCli({
      args: ["ci", "run", "--repo", repo.path, "--base", "no-such-branch"],
      configHome: await configHome(),
    });

    expect(result.exitCode).toBe(2);
    expect(cliErrorCategory(result.stderr)).toBe("config");
    const root = await repo.git("rev-parse", "--show-toplevel");
    expect(cliErrorMessage(result.stderr)).toBe(`--base no-such-branch is not a commit in ${root}`);
  });
});

const unitSkipReason = requireServer("ci › unit stage", ["transforms", "transformTests"]);

const CreatedTransform = z.object({ id: z.number().int(), entity_id: z.string() });

type CheckResultEvent = Extract<CiEvent, { type: "check.result" }>;

interface ExpectedRows {
  "extra-rows": unknown[];
  "missing-rows": unknown[];
  "cell-mismatches": unknown[];
}

function totalsBody(operator: "+" | "-"): TransformCreateInput {
  return {
    name: "Order totals",
    source: {
      type: "query",
      query: {
        type: "native",
        database: SEEDED.warehouseDbId,
        native: {
          query: `SELECT id, subtotal_cents ${operator} tax_cents AS total_cents FROM orders`,
        },
      },
    },
    target: {
      type: "table",
      database: SEEDED.warehouseDbId,
      schema: "public",
      name: "ci_order_totals",
    },
  };
}

describe.skipIf(unitSkipReason !== null)("ci e2e › unit stage", () => {
  it("refuses a changed transform the instance does not hold", async () => {
    await repo.git("checkout", "-q", "-b", "feature");
    await repo.put(
      "transforms/absent.yaml",
      `name: Absent\nentity_id: ${TRANSFORM_ID}\nsource:\n  type: query\ntarget:\n  name: t\nserdes/meta:\n- model: Transform\n`,
    );
    await repo.put("transforms/absent/test.yaml", testYaml(TRANSFORM_ID));
    await repo.commitAll("add a transform the instance never saw, with a test");

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode).toBe(1);
    const events = eventsOf(result.stdout);
    const expected = [
      ...lintStage(),
      { type: "stage.start", stage: "unit" },
      {
        type: "check.result",
        stage: "unit",
        check: { kind: "transform-test", id: TRANSFORM_ID, label: "Absent" },
        verdict: "refused",
        warnings: [],
        ms: 0,
        detail: {
          error_code: "ci.entity-not-on-instance",
          message:
            "the entity is in the branch but not on the Metabase instance; load the branch into it first",
        },
      },
      { type: "stage.end", stage: "unit", status: "errored", stopped: null, skipped: null },
      {
        type: "job.end",
        state: "errored",
        counts: { checks: LINT_CHECKS + 1, warnings: 0 },
      },
    ];
    expect(events.slice(1)).toEqual(sequenced(expected, 1));
  });

  it("fails on a transform whose test catches its bug, passing the mismatch through, and passes once it is fixed", async () => {
    const {
      id: transformId,
      entityId,
      testId,
      base,
      head,
    } = await testedBranch({
      type: "transform",
      model: "Transform",
      noun: "transform",
      schema: CreatedTransform,
      path: "transforms/order_totals",
      yaml: "source:\n  type: query\ntarget:\n  name: t\n",
      body: totalsBody("-"),
      test: {
        name: "total adds tax",
        inputs: [
          {
            table: { schema: "public", name: "orders" },
            format: "rows",
            columns: [
              { name: "id", cast_type: "INTEGER" },
              { name: "subtotal_cents", cast_type: "BIGINT" },
              { name: "tax_cents", cast_type: "BIGINT" },
            ],
            rows: [{ id: 1, subtotal_cents: 100, tax_cents: 10 }],
          },
        ],
        expectations: [
          {
            type: "equals",
            name: "total is subtotal plus tax",
            format: "rows",
            columns: [
              { name: "id", cast_type: "INTEGER" },
              { name: "total_cents", cast_type: "BIGINT" },
            ],
            rows: [{ id: 1, total_cents: 110 }],
          },
        ],
      },
    });

    function expectedEvents(verdict: "passed" | "failed", rows: ExpectedRows): unknown[] {
      const bodies = [
        {
          type: "job.start",
          v: 4,
          mode: "branch",
          snapshot: { base, head },
          checked: [{ type: "transform", entity_id: entityId, name: "Order totals" }],
          warnings: [],
        },
        ...lintStage(),
        { type: "stage.start", stage: "unit" },
        {
          type: "check.result",
          stage: "unit",
          check: { kind: "transform-test", id: testId, label: "Order totals: total adds tax" },
          verdict,
          warnings: [],
          ms: expect.any(Number),
          detail: {
            status: verdict,
            expectations: [
              {
                name: "total is subtotal plus tax",
                type: "equals",
                status: verdict,
                columns: [
                  { name: "id", database_type: "int4" },
                  { name: "total_cents", database_type: "int8" },
                ],
                "row-counts": { actual: 1, expected: 1 },
                ...rows,
                truncated: 0,
              },
            ],
            tables: expect.any(Object),
          },
        },
        {
          type: "stage.end",
          stage: "unit",
          status: verdict,
          stopped: null,
          skipped: null,
        },
        {
          type: "job.end",
          state: verdict,
          counts: { checks: 1 + LINT_CHECKS, warnings: 0 },
        },
      ];
      return sequenced(bodies, 0);
    }

    function stoodInFor(events: CiEvent[]): string[] {
      const check = events.find(
        (event): event is CheckResultEvent =>
          event.type === "check.result" && event.stage === "unit",
      );
      if (check === undefined) {
        throw new Error("no unit check.result event");
      }
      return Object.values(DataTestRunResult.parse(check.detail).tables).toSorted();
    }

    const broken = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(broken.exitCode).toBe(1);
    expect(eventsOf(broken.stdout)).toEqual(
      expectedEvents("failed", {
        "extra-rows": [{ id: 1, total_cents: 90 }],
        "missing-rows": [{ id: 1, total_cents: 110 }],
        "cell-mismatches": [{ column: "total_cents", expected: 110, actual: 90 }],
      }),
    );
    expect(stoodInFor(eventsOf(broken.stdout))).toEqual([
      "public.ci_order_totals",
      "public.orders",
    ]);

    const fixed = await mb(
      ["transform", "update", String(transformId), "--json"],
      JSON.stringify(totalsBody("+")),
    );
    expect(fixed.exitCode, fixed.stderr).toBe(0);
    const passing = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(passing.exitCode, passing.stderr).toBe(0);
    expect(eventsOf(passing.stdout)).toEqual(
      expectedEvents("passed", { "extra-rows": [], "missing-rows": [], "cell-mismatches": [] }),
    );
  });
});

interface TestBody {
  name: string;
  inputs: object[];
  expectations: object[];
}

interface SyncedEntity {
  type: DataTestType;
  model: "Transform" | "Card" | "Segment" | "Measure" | "Action";
  noun: "transform" | "card" | "segment" | "measure" | "data-action";
  schema: z.ZodType<Pick<Card | Segment | Measure | DataAction, "id" | "entity_id">>;
  path: string;
  yaml?: string;
  body: Pick<Card, "name">;
  test: TestBody;
}

interface TestedBranch {
  id: number;
  entityId: string;
  testId: string;
  base: string;
  head: string;
}

async function testedBranch(entity: SyncedEntity): Promise<TestedBranch> {
  const { type, model, noun, schema, path, yaml = "", body } = entity;
  const created = await mb([noun, "create", "--json", "--full"], JSON.stringify(body));
  expect(created.exitCode, created.stderr).toBe(0);
  const { id, entity_id: entityId } = parseJson(created.stdout, schema);
  assert(entityId !== null, `expected the ${type} to carry an entity_id`);
  const test = await mb(
    ["test", "create", "--id", `${type}:${id}`, "--json"],
    JSON.stringify(entity.test),
  );
  expect(test.exitCode, test.stderr).toBe(0);
  const testId = String(parseJson(test.stdout, DataTestCompact).id);
  const base = await repo.git("rev-parse", "HEAD");
  await repo.git("checkout", "-q", "-b", "feature");
  await repo.put(
    `${path}.yaml`,
    `name: ${body.name}\nentity_id: ${entityId}\n${yaml}serdes/meta:\n- model: ${model}\n`,
  );
  await repo.put(
    `${path}/test.yaml`,
    `entity_id: bRvM7DLesF1fOV4kRHidq\n${type}_id: ${entityId}\nexpectations:\n- name: e\n  type: empty\nserdes/meta:\n- model: ${model}Test\n`,
  );
  const head = await repo.commitAll(`add ${type} and its test`);
  return { id, entityId, testId, base, head };
}

function archivedEntityStage(check: object): unknown[] {
  return sequenced(
    [
      { type: "stage.start", stage: "unit" },
      {
        type: "check.result",
        stage: "unit",
        check,
        verdict: "refused",
        warnings: [],
        ms: expect.any(Number),
        detail: {
          error_code: "ci.entity-archived",
          message:
            "the branch has a test for this entity, but the entity is archived on the Metabase instance, and Metabase runs no test of an archived entity; unarchive it, or delete its tests",
        },
      },
      { type: "stage.end", stage: "unit", status: "errored", stopped: null, skipped: null },
    ],
    UNIT_FIRST_SEQ,
  );
}

function coversSyncedEntity(entity: SyncedEntity, passedExpectation: object): void {
  const { type, noun, body, test } = entity;
  const kind = `${type}-test`;

  it(`runs the ${type} test of a changed ${type}, reported as ${kind}`, async () => {
    const { entityId, testId, base, head } = await testedBranch(entity);

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(eventsOf(result.stdout)).toEqual(
      sequenced(
        [
          {
            type: "job.start",
            v: 4,
            mode: "branch",
            snapshot: { base, head },
            checked: [{ type, entity_id: entityId, name: body.name }],
            warnings: [],
          },
          ...lintStage(),
          { type: "stage.start", stage: "unit" },
          {
            type: "check.result",
            stage: "unit",
            check: { kind, id: testId, label: `${body.name}: ${test.name}` },
            verdict: "passed",
            warnings: [],
            ms: expect.any(Number),
            detail: {
              status: "passed",
              expectations: [passedExpectation],
              tables: expect.any(Object),
            },
          },
          { type: "stage.end", stage: "unit", status: "passed", stopped: null, skipped: null },
          {
            type: "job.end",
            state: "passed",
            counts: { checks: 1 + LINT_CHECKS, warnings: 0 },
          },
        ],
        0,
      ),
    );
  });

  it(`refuses a tested ${type} the instance holds archived, naming the remedy rather than a load`, async () => {
    const { id, entityId } = await testedBranch(entity);
    const archived = await mb([noun, "archive", String(id), "--json"]);
    expect(archived.exitCode, archived.stderr).toBe(0);

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode).toBe(1);
    expect(unitEvents(result.stdout)).toEqual(
      archivedEntityStage({ kind, id: entityId, label: body.name }),
    );
  });
}

const cardUnitSkipReason = requireServer("ci › unit stage › card tests", ["cardTests"]);

describe.skipIf(cardUnitSkipReason !== null)("ci e2e › unit stage › card tests", () => {
  const TESTED_CARD: SyncedEntity = {
    type: "card",
    model: "Card",
    noun: "card",
    schema: Card,
    path: "collections/main/cards/order_totals",
    body: ORDER_TOTALS_CARD,
    test: NO_NEGATIVE_TOTALS_TEST,
  };

  coversSyncedEntity(TESTED_CARD, {
    name: "no negative totals",
    type: "empty",
    status: "passed",
  });

  it("fails the test of a card the branch leaves answering two columns of one name", async () => {
    const { id: cardId, testId } = await testedBranch(TESTED_CARD);
    const broken = await mb(
      ["card", "update", String(cardId), "--json"],
      JSON.stringify({
        dataset_query: {
          ...ORDER_TOTALS_CARD.dataset_query,
          native: { query: "SELECT id, subtotal_cents + tax_cents AS id FROM orders" },
        },
      }),
    );
    expect(broken.exitCode, broken.stderr).toBe(0);

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode).toBe(1);
    expect(unitEvents(result.stdout)).toEqual(
      sequenced(
        [
          { type: "stage.start", stage: "unit" },
          {
            type: "check.result",
            stage: "unit",
            check: {
              kind: "card-test",
              id: testId,
              label: "Order totals: totals are never negative",
            },
            verdict: "failed",
            warnings: [],
            ms: expect.any(Number),
            detail: {
              error_code: "card-test.duplicate-output-columns",
              message:
                "The output of the query under test has more than one column named: id. A run stores the output in a table, which cannot hold two columns of one name.",
              tables: null,
              table_columns: null,
              columns: ["id"],
              placeholders: null,
            },
          },
          {
            type: "stage.end",
            stage: "unit",
            status: "failed",
            stopped: null,
            skipped: null,
          },
        ],
        UNIT_FIRST_SEQ,
      ),
    );
  });
});

const fixtureUnitSkipReason = requireServer("ci › unit stage › test fixtures", [
  "cardTests",
  "dataTestFixtures",
]);

function fixtureYaml(fixture: TestFixture, taxCents: number): string {
  return `entity_id: ${fixture.entity_id}\nname: ${fixture.name}\nformat: rows\ncolumns: ${JSON.stringify(fixture.columns)}\nrows: [{"id": 1, "subtotal_cents": 100, "tax_cents": ${taxCents}}]\nserdes/meta:\n- model: TestFixture\n`;
}

describe.skipIf(fixtureUnitSkipReason !== null)("ci e2e › unit stage › test fixtures", () => {
  const CARD_PATH = "collections/main/cards/order_totals";
  const FIXTURE_PATH = "data_test_fixtures/one_order.yaml";
  const [ordersInput] = ORDER_TOTALS_INPUTS;
  assert(ordersInput !== undefined, "expected the order totals test to read orders");

  it("runs the test of an unchanged card when the branch changes only the fixture it reads", async () => {
    const card = await mb(
      ["card", "create", "--json", "--full"],
      JSON.stringify(ORDER_TOTALS_CARD),
    );
    expect(card.exitCode, card.stderr).toBe(0);
    const { id: cardId, entity_id: cardEntityId } = parseJson(card.stdout, Card);
    assert(cardEntityId !== null, "expected the card to carry an entity_id");
    const created = await mb(
      ["test-fixture", "create", "--json", "--full"],
      JSON.stringify({ name: "one order", columns: ordersInput.columns, rows: ordersInput.rows }),
    );
    expect(created.exitCode, created.stderr).toBe(0);
    const fixture = parseJson(created.stdout, TestFixture);
    const test = await mb(
      ["test", "create", "--id", `card:${cardId}`, "--json"],
      JSON.stringify({
        ...NO_NEGATIVE_TOTALS_TEST,
        inputs: [{ table: ordersInput.table, format: "fixture", fixture_id: fixture.entity_id }],
      }),
    );
    expect(test.exitCode, test.stderr).toBe(0);
    const testId = String(parseJson(test.stdout, DataTestCompact).id);
    await repo.put(
      `${CARD_PATH}.yaml`,
      `name: ${ORDER_TOTALS_CARD.name}\nentity_id: ${cardEntityId}\nserdes/meta:\n- model: Card\n`,
    );
    await repo.put(
      `${CARD_PATH}/test.yaml`,
      `entity_id: bRvM7DLesF1fOV4kRHidq\ncard_id: ${cardEntityId}\ninputs:\n- table:\n    name: orders\n  format: fixture\n  fixture_id: ${fixture.entity_id}\nexpectations:\n- name: e\n  type: empty\nserdes/meta:\n- model: CardTest\n`,
    );
    await repo.put(FIXTURE_PATH, fixtureYaml(fixture, 10));
    const base = await repo.commitAll("add the card, its test and the fixture it reads");
    await repo.git("checkout", "-q", "-b", "feature");
    await repo.put(FIXTURE_PATH, fixtureYaml(fixture, 20));
    const head = await repo.commitAll("change the fixture's tax");

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(eventsOf(result.stdout)).toEqual(
      sequenced(
        [
          {
            type: "job.start",
            v: 4,
            mode: "branch",
            snapshot: { base, head },
            checked: [{ type: "card", entity_id: cardEntityId, name: ORDER_TOTALS_CARD.name }],
            warnings: [],
          },
          ...lintStage(),
          { type: "stage.start", stage: "unit" },
          {
            type: "check.result",
            stage: "unit",
            check: {
              kind: "card-test",
              id: testId,
              label: `${ORDER_TOTALS_CARD.name}: ${NO_NEGATIVE_TOTALS_TEST.name}`,
            },
            verdict: "passed",
            warnings: [],
            ms: expect.any(Number),
            detail: {
              status: "passed",
              expectations: [{ name: "no negative totals", type: "empty", status: "passed" }],
              tables: expect.any(Object),
            },
          },
          { type: "stage.end", stage: "unit", status: "passed", stopped: null, skipped: null },
          {
            type: "job.end",
            state: "passed",
            counts: { checks: 1 + LINT_CHECKS, warnings: 0 },
          },
        ],
        0,
      ),
    );
  });
});

const unlicensedUnitSkipReason = requireServerWithout("ci › unit stage › unlicensed", [
  "cardTests",
]);

describe.skipIf(unlicensedUnitSkipReason !== null)("ci e2e › unit stage › unlicensed", () => {
  it("passes a changed card the branch does not test, on a server that cannot test cards", async () => {
    const read = await mb(["card", "get", String(SEEDED.ordersCardId), "--json", "--full"]);
    expect(read.exitCode, read.stderr).toBe(0);
    const { entity_id: entityId, name } = parseJson(read.stdout, Card);
    assert(entityId !== null, "expected the seeded card to carry an entity_id");
    const base = await repo.git("rev-parse", "HEAD");
    await repo.git("checkout", "-q", "-b", "feature");
    await repo.put(
      "collections/main/cards/orders.yaml",
      `name: ${JSON.stringify(name)}\nentity_id: ${entityId}\nserdes/meta:\n- model: Card\n`,
    );
    const head = await repo.commitAll("change a card");

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(eventsOf(result.stdout)).toEqual(
      sequenced(
        [
          {
            type: "job.start",
            v: 4,
            mode: "branch",
            snapshot: { base, head },
            checked: [{ type: "card", entity_id: entityId, name }],
            warnings: [],
          },
          ...lintStage(),
          { type: "stage.start", stage: "unit" },
          { type: "stage.end", stage: "unit", status: "passed", stopped: null, skipped: null },
          {
            type: "job.end",
            state: "passed",
            counts: { checks: LINT_CHECKS, warnings: 0 },
          },
        ],
        0,
      ),
    );
  });
});

const segmentUnitSkipReason = requireServer("ci › unit stage › segment tests", ["segmentTests"]);

describe.skipIf(segmentUnitSkipReason !== null)("ci e2e › unit stage › segment tests", () => {
  const TESTED_SEGMENT: SyncedEntity = {
    type: "segment",
    model: "Segment",
    noun: "segment",
    schema: Segment,
    path: "databases/warehouse/schemas/public/tables/orders/segments/positive_id_orders",
    body: POSITIVE_ID_SEGMENT,
    test: ONLY_POSITIVE_IDS_TEST,
  };

  coversSyncedEntity(TESTED_SEGMENT, ONLY_POSITIVE_IDS_RESULT);
});

const measureUnitSkipReason = requireServer("ci › unit stage › measure tests", ["measureTests"]);

describe.skipIf(measureUnitSkipReason !== null)("ci e2e › unit stage › measure tests", () => {
  const TESTED_MEASURE: SyncedEntity = {
    type: "measure",
    model: "Measure",
    noun: "measure",
    schema: Measure,
    path: "databases/warehouse/schemas/public/tables/orders/measures/positive_id_order_count",
    body: POSITIVE_ID_COUNT_MEASURE,
    test: TWO_POSITIVE_IDS_TEST,
  };

  coversSyncedEntity(TESTED_MEASURE, TWO_POSITIVE_IDS_RESULT);
});

const actionUnitSkipReason = requireServer("ci › unit stage › action tests", ["actionTests"]);

describe.skipIf(actionUnitSkipReason !== null)("ci e2e › unit stage › action tests", () => {
  const TESTED_ACTION: SyncedEntity = {
    type: "action",
    model: "Action",
    noun: "data-action",
    schema: DataAction,
    path: "collections/data-actions/rename_customer",
    body: RENAME_CUSTOMER_ACTION,
    test: ONE_RENAMED_TEST,
  };

  beforeEach(() => allowActionTests(bootstrap));

  coversSyncedEntity(TESTED_ACTION, ONE_RENAMED_RESULT);
});
