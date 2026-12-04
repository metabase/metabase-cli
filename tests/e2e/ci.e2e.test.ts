import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, assert, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { Card } from "@metabase/client/domain/card";
import { DataAction } from "@metabase/client/domain/data-action";
import { DataTestCompact, DataTestRunResult } from "@metabase/client/domain/data-test";
import { Segment } from "@metabase/client/domain/segment";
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
import { NO_NEGATIVE_TOTALS_TEST, ORDER_TOTALS_CARD } from "./card-test-fixtures";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { type RunCliResult, cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import {
  ONLY_POSITIVE_IDS_RESULT,
  ONLY_POSITIVE_IDS_TEST,
  POSITIVE_ID_SEGMENT,
} from "./segment-test-fixtures";
import { requireActionTestServer, requirementFailure, requireServer } from "./server-gate";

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
        v: 2,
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

const Created = z.object({ id: z.number().int() });
const WithEntityId = z.object({ entity_id: z.string() });

type CheckResultEvent = Extract<CiEvent, { type: "check.result" }>;

interface ExpectedRows {
  "extra-rows": unknown[];
  "missing-rows": unknown[];
  "cell-mismatches": unknown[];
}

function totalsBody(operator: "+" | "-"): unknown {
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
    const created = await mb(["transform", "create", "--json"], JSON.stringify(totalsBody("-")));
    expect(created.exitCode, created.stderr).toBe(0);
    const transformId = parseJson(created.stdout, Created).id;
    const full = await mb(["transform", "get", String(transformId), "--full", "--json"]);
    const entityId = parseJson(full.stdout, WithEntityId).entity_id;
    const test = await mb(
      ["test", "create", "--id", `transform:${transformId}`, "--json"],
      JSON.stringify({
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
      }),
    );
    expect(test.exitCode, test.stderr).toBe(0);
    const testId = String(parseJson(test.stdout, Created).id);
    const base = await repo.git("rev-parse", "HEAD");
    await repo.git("checkout", "-q", "-b", "feature");
    await repo.put(
      "transforms/order_totals.yaml",
      `name: Order totals\nentity_id: ${entityId}\nsource:\n  type: query\ntarget:\n  name: t\nserdes/meta:\n- model: Transform\n`,
    );
    await repo.put("transforms/order_totals/total_adds_tax.yaml", testYaml(entityId));
    const head = await repo.commitAll("add transform and its test");

    function expectedEvents(verdict: "passed" | "failed", rows: ExpectedRows): unknown[] {
      const bodies = [
        {
          type: "job.start",
          v: 2,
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

interface SyncedEntity {
  type: "card" | "segment" | "action";
  model: "Card" | "Segment" | "Action";
  id: number;
  entityId: string;
  name: string;
}

interface TestedBranch {
  testId: string;
  base: string;
  head: string;
}

async function testedBranch(
  entity: SyncedEntity,
  path: string,
  testBody: object,
): Promise<TestedBranch> {
  const { type, model, id, entityId, name } = entity;
  const test = await mb(
    ["test", "create", "--id", `${type}:${id}`, "--json"],
    JSON.stringify(testBody),
  );
  expect(test.exitCode, test.stderr).toBe(0);
  const testId = String(parseJson(test.stdout, DataTestCompact).id);
  const base = await repo.git("rev-parse", "HEAD");
  await repo.git("checkout", "-q", "-b", "feature");
  await repo.put(
    `${path}.yaml`,
    `name: ${name}\nentity_id: ${entityId}\nserdes/meta:\n- model: ${model}\n`,
  );
  await repo.put(
    `${path}/test.yaml`,
    `entity_id: bRvM7DLesF1fOV4kRHidq\n${type}_id: ${entityId}\nexpectations:\n- name: e\n  type: empty\nserdes/meta:\n- model: ${model}Test\n`,
  );
  const head = await repo.commitAll(`add ${type} and its test`);
  return { testId, base, head };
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

const cardUnitSkipReason = requireServer("ci › unit stage › card tests", ["cardTests"]);

describe.skipIf(cardUnitSkipReason !== null)("ci e2e › unit stage › card tests", () => {
  interface TestedCard extends TestedBranch {
    cardId: number;
    entityId: string;
  }

  async function testedCardBranch(): Promise<TestedCard> {
    const card = await mb(
      ["card", "create", "--json", "--full"],
      JSON.stringify(ORDER_TOTALS_CARD),
    );
    expect(card.exitCode, card.stderr).toBe(0);
    const { id: cardId, entity_id: entityId } = parseJson(card.stdout, Card);
    assert(entityId !== null, "expected the card to carry an entity_id");
    const branch = await testedBranch(
      { type: "card", model: "Card", id: cardId, entityId, name: ORDER_TOTALS_CARD.name },
      "collections/main/cards/order_totals",
      NO_NEGATIVE_TOTALS_TEST,
    );
    return { cardId, entityId, ...branch };
  }

  it("runs the card test of a card the branch changed, as a card-test check", async () => {
    const { entityId, testId, base, head } = await testedCardBranch();

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode, result.stderr).toBe(0);
    const events = eventsOf(result.stdout);
    expect(events).toEqual(
      sequenced(
        [
          {
            type: "job.start",
            v: 2,
            snapshot: { base, head },
            checked: [{ type: "card", entity_id: entityId, name: "Order totals" }],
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
              label: "Order totals: totals are never negative",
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

  it("refuses a tested card the instance holds archived, naming the remedy rather than a load", async () => {
    const { cardId, entityId } = await testedCardBranch();
    const archived = await mb(["card", "archive", String(cardId), "--json"]);
    expect(archived.exitCode, archived.stderr).toBe(0);

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode).toBe(1);
    expect(unitEvents(result.stdout)).toEqual(
      archivedEntityStage({ kind: "card-test", id: entityId, label: "Order totals" }),
    );
  });

  it("fails the test of a card the branch leaves answering two columns of one name", async () => {
    const { cardId, testId } = await testedCardBranch();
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

const segmentUnitSkipReason = requireServer("ci › unit stage › segment tests", ["segmentTests"]);

describe.skipIf(segmentUnitSkipReason !== null)("ci e2e › unit stage › segment tests", () => {
  interface TestedSegment extends TestedBranch {
    segmentId: number;
    entityId: string;
  }

  async function testedSegmentBranch(): Promise<TestedSegment> {
    const segment = await mb(
      ["segment", "create", "--json", "--full"],
      JSON.stringify(POSITIVE_ID_SEGMENT),
    );
    expect(segment.exitCode, segment.stderr).toBe(0);
    const { id: segmentId, entity_id: entityId } = parseJson(segment.stdout, Segment);
    assert(entityId !== null, "expected the segment to carry an entity_id");
    const branch = await testedBranch(
      {
        type: "segment",
        model: "Segment",
        id: segmentId,
        entityId,
        name: POSITIVE_ID_SEGMENT.name,
      },
      "databases/warehouse/schemas/public/tables/orders/segments/positive_id_orders",
      ONLY_POSITIVE_IDS_TEST,
    );
    return { segmentId, entityId, ...branch };
  }

  it("runs the segment test of a segment the branch changed, as a segment-test check", async () => {
    const { entityId, testId, base, head } = await testedSegmentBranch();

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(eventsOf(result.stdout)).toEqual(
      sequenced(
        [
          {
            type: "job.start",
            v: 2,
            snapshot: { base, head },
            checked: [{ type: "segment", entity_id: entityId, name: "Positive id orders" }],
            warnings: [],
          },
          ...lintStage(),
          { type: "stage.start", stage: "unit" },
          {
            type: "check.result",
            stage: "unit",
            check: {
              kind: "segment-test",
              id: testId,
              label: "Positive id orders: keeps only positive ids",
            },
            verdict: "passed",
            warnings: [],
            ms: expect.any(Number),
            detail: {
              status: "passed",
              expectations: [ONLY_POSITIVE_IDS_RESULT],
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

  it("refuses a tested segment the instance holds archived", async () => {
    const { segmentId, entityId } = await testedSegmentBranch();
    const archived = await mb(["segment", "archive", String(segmentId), "--json"]);
    expect(archived.exitCode, archived.stderr).toBe(0);

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode).toBe(1);
    expect(unitEvents(result.stdout)).toEqual(
      archivedEntityStage({ kind: "segment-test", id: entityId, label: "Positive id orders" }),
    );
  });
});

const actionUnitSkipReason = requireActionTestServer("ci › unit stage › action tests");

describe.skipIf(actionUnitSkipReason !== null)("ci e2e › unit stage › action tests", () => {
  interface TestedAction extends TestedBranch {
    actionId: number;
    entityId: string;
  }

  async function testedActionBranch(): Promise<TestedAction> {
    await allowActionTests(bootstrap);
    const action = await mb(
      ["data-action", "create", "--json", "--full"],
      JSON.stringify(RENAME_CUSTOMER_ACTION),
    );
    expect(action.exitCode, action.stderr).toBe(0);
    const { id: actionId, entity_id: entityId } = parseJson(action.stdout, DataAction);
    assert(entityId !== null, "expected the action to carry an entity_id");
    const branch = await testedBranch(
      {
        type: "action",
        model: "Action",
        id: actionId,
        entityId,
        name: RENAME_CUSTOMER_ACTION.name,
      },
      "collections/data-actions/rename_customer",
      ONE_RENAMED_TEST,
    );
    return { actionId, entityId, ...branch };
  }

  it("runs the action test of an action the branch changed, as an action-test check", async () => {
    const { entityId, testId, base, head } = await testedActionBranch();

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(eventsOf(result.stdout)).toEqual(
      sequenced(
        [
          {
            type: "job.start",
            v: 2,
            snapshot: { base, head },
            checked: [{ type: "action", entity_id: entityId, name: "Rename customer" }],
            warnings: [],
          },
          ...lintStage(),
          { type: "stage.start", stage: "unit" },
          {
            type: "check.result",
            stage: "unit",
            check: {
              kind: "action-test",
              id: testId,
              label: "Rename customer: renames one customer",
            },
            verdict: "passed",
            warnings: [],
            ms: expect.any(Number),
            detail: {
              status: "passed",
              expectations: [ONE_RENAMED_RESULT],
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

  it("refuses a tested action the instance holds archived", async () => {
    const { actionId, entityId } = await testedActionBranch();
    const archived = await mb(["data-action", "archive", String(actionId), "--json"]);
    expect(archived.exitCode, archived.stderr).toBe(0);

    const result = await mb(["ci", "run", "--repo", repo.path, "--base", "main"]);

    expect(result.exitCode).toBe(1);
    expect(unitEvents(result.stdout)).toEqual(
      archivedEntityStage({ kind: "action-test", id: entityId, label: "Rename customer" }),
    );
  });
});
