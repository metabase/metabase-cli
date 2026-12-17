import { assert, beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";

import { CardCompact } from "@metabase/client/domain/card";
import {
  DATA_TEST_SCHEMAS,
  DataTestCompact,
  type DataTestRunCompact,
  DataTestRunDetailCompact,
  DataTestRunResult,
} from "@metabase/client/domain/data-test";
import { parseJson } from "@metabase/client/json";

import { DeleteResult } from "../../packages/cli/src/commands/delete-runtime";
import { RESULT_OVERSIZE_HINT } from "../../packages/cli/src/commands/test/get-run";
import { TestListEnvelope } from "../../packages/cli/src/commands/test/list";
import { TestRunListEnvelope } from "../../packages/cli/src/commands/test/runs";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import {
  NO_NEGATIVE_TOTALS,
  NO_NEGATIVE_TOTALS_TEST,
  ORDER_TOTALS_CARD,
  ORDER_TOTALS_INPUTS,
} from "./card-test-fixtures";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { neverRunReadKeys } from "./data-test-cli";
import {
  cleanupConfigHome,
  mkTempConfigHome,
  runCli,
  runCliAsAdmin,
  type RunCliResult,
} from "./run-cli";
import { SEEDED } from "./seed/seeded";
import { requireServer } from "./server-gate";

const FIXED_NOW = "2026-10-13T00:00:00Z";

const skipReason = requireServer("test › card tests", ["cardTests", "dataTestRuns"]);

const fixedClockSkipReason = requireServer("test › card tests › now", [
  "cardTests",
  "dataTestFixedClock",
]);

const ALWAYS_FAILING_TEST = {
  name: "no order at all",
  inputs: ORDER_TOTALS_INPUTS,
  expectations: [{ type: "empty", name: "no rows", sql: "SELECT * FROM {{output}}" }],
};

// The temp tables carry generated names, so only the tables they stood in for are pinned.
function stoodInFor(result: DataTestRunResult): string[] {
  return Object.values(result.tables).toSorted();
}

const ORDER_COUNT_MODEL = {
  name: "Order count",
  type: "model",
  display: "table",
  visualization_settings: {},
  collection_id: SEEDED.defaultCollectionId,
  dataset_query: {
    "lib/type": "mbql/query",
    database: SEEDED.warehouseDbId,
    stages: [
      {
        "lib/type": "mbql.stage/mbql",
        "source-table": SEEDED.tables.orders,
        aggregation: [["count", {}]],
      },
    ],
  },
};

const TWO_ORDERS_TEST = {
  name: "counts every order",
  inputs: [
    {
      table: { schema: "public", name: "orders" },
      format: "rows",
      columns: [{ name: "id", cast_type: "INTEGER" }],
      rows: [{ id: 1 }, { id: 2 }],
    },
  ],
  expectations: [
    {
      type: "equals",
      name: "two orders",
      format: "rows",
      columns: [{ name: "count", cast_type: "BIGINT" }],
      rows: [{ count: 2 }],
    },
  ],
};

function nativeCard(name: string, query: string): object {
  return {
    ...ORDER_TOTALS_CARD,
    name,
    dataset_query: { ...ORDER_TOTALS_CARD.dataset_query, native: { query } },
  };
}

function runRow(testId: number, status: "passed" | "failed"): DataTestRunCompact {
  return {
    id: expect.any(Number),
    test_type: "card",
    test_id: testId,
    initiated_by: expect.any(Number),
    start_time: expect.any(String),
    end_time: expect.any(String),
    status,
  };
}

function listItem(
  testId: number,
  cardId: number,
): z.infer<typeof TestListEnvelope>["data"][number] {
  return {
    test_type: "card",
    id: testId,
    target_id: cardId,
    name: NO_NEGATIVE_TOTALS_TEST.name,
    description: null,
  };
}

const EMPTY_LIST = {
  data: [],
  returned: 0,
  offset: 0,
  total: 0,
  has_more: false,
  next_offset: null,
};

function runIds(page: z.infer<typeof TestRunListEnvelope>): number[] {
  return page.data.map((run) => run.id);
}

describe.skipIf(skipReason !== null)("test e2e, card tests", () => {
  let bootstrap: E2EBootstrap;

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  function mb(args: string[], stdin?: string): Promise<RunCliResult> {
    return runCliAsAdmin(bootstrap, args, stdin);
  }

  async function mbAsLimited(args: string[]): Promise<RunCliResult> {
    const configHome = await mkTempConfigHome();
    try {
      const env = { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.limitedApiKey };
      return await runCli({ args, configHome, env });
    } finally {
      await cleanupConfigHome(configHome);
    }
  }

  async function createCard(body: object = ORDER_TOTALS_CARD): Promise<number> {
    const card = await mb(["card", "create", "--json"], JSON.stringify(body));
    expect(card.exitCode, card.stderr).toBe(0);
    return parseJson(card.stdout, CardCompact).id;
  }

  async function createCardTest(
    cardId: number,
    body: object = NO_NEGATIVE_TOTALS_TEST,
  ): Promise<number> {
    const test = await mb(
      ["test", "create", "--id", `card:${cardId}`, "--json"],
      JSON.stringify(body),
    );
    expect(test.exitCode, test.stderr).toBe(0);
    return parseJson(test.stdout, DataTestCompact).id;
  }

  async function runTest(testId: number, exitCode: number): Promise<void> {
    const run = await mb(["test", "run", "--id", `card-test:${testId}`, "--json"]);
    expect(run.exitCode, run.stderr).toBe(exitCode);
  }

  it("creates a card test and lists it under its card", async () => {
    const cardId = await createCard();
    const testId = await createCardTest(cardId);

    const list = await mb(["test", "list", "--id", `card:${cardId}`, "--json"]);

    expect(list.exitCode, list.stderr).toBe(0);
    expect(parseJson(list.stdout, TestListEnvelope)).toEqual({
      data: [listItem(testId, cardId)],
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("gets a card test in full, with its inputs, its expectations and no run yet", async () => {
    const cardId = await createCard();
    const testId = await createCardTest(cardId);

    const get = await mb(["test", "get", "--id", `card-test:${testId}`, "--full", "--json"]);

    expect(get.exitCode, get.stderr).toBe(0);
    expect(parseJson(get.stdout, DATA_TEST_SCHEMAS.card)).toEqual({
      id: testId,
      entity_id: expect.any(String),
      card_id: cardId,
      creator_id: expect.any(Number),
      name: "totals are never negative",
      description: null,
      now: null,
      inputs: ORDER_TOTALS_INPUTS,
      expectations: NO_NEGATIVE_TOTALS,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      ...neverRunReadKeys("card"),
    });
  });

  it("updates only the fields the body carries", async () => {
    const cardId = await createCard();
    const testId = await createCardTest(cardId);

    const update = await mb(
      ["test", "update", "--id", `card-test:${testId}`, "--json"],
      JSON.stringify({ name: "renamed", description: "pins the sign of the total" }),
    );

    expect(update.exitCode, update.stderr).toBe(0);
    expect(parseJson(update.stdout, DataTestCompact)).toEqual({
      id: testId,
      name: "renamed",
      description: "pins the sign of the total",
      now: null,
    });
  });

  describe.skipIf(fixedClockSkipReason !== null)("now", () => {
    it("saves the fixed clock of a test of a card built without SQL, and shows it in get", async () => {
      const cardId = await createCard(ORDER_COUNT_MODEL);
      const testId = await createCardTest(cardId, { ...TWO_ORDERS_TEST, now: FIXED_NOW });

      const get = await mb(["test", "get", "--id", `card-test:${testId}`, "--json"]);

      expect(get.exitCode, get.stderr).toBe(0);
      expect(parseJson(get.stdout, DataTestCompact)).toEqual({
        id: testId,
        name: "counts every order",
        description: null,
        now: FIXED_NOW,
      });
    });

    it("puts a test back on the real clock when an update sends a null `now`", async () => {
      const cardId = await createCard(ORDER_COUNT_MODEL);
      const testId = await createCardTest(cardId, { ...TWO_ORDERS_TEST, now: FIXED_NOW });

      const update = await mb(
        ["test", "update", "--id", `card-test:${testId}`, "--json"],
        JSON.stringify({ now: null }),
      );

      expect(update.exitCode, update.stderr).toBe(0);
      expect(parseJson(update.stdout, DataTestCompact)).toEqual({
        id: testId,
        name: "counts every order",
        description: null,
        now: null,
      });
    });

    it("passes on the server's refusal of `now` on a card written in SQL", async () => {
      const cardId = await createCard();

      const created = await mb(
        ["test", "create", "--id", `card:${cardId}`, "--json"],
        JSON.stringify({ ...NO_NEGATIVE_TOTALS_TEST, now: FIXED_NOW }),
      );

      expect(created.exitCode).toBe(1);
      expect(cliErrorCategory(created.stderr)).toBe("http");
      expect(cliErrorMessage(created.stderr)).toBe(
        "This test cannot set `now`: its query is written in SQL, or built on a question written in SQL, and `now` does not change the current time inside SQL. Remove `now`, or test a query built without SQL.",
      );
    });
  });

  it("runs a card test against its fixtures, and lists the run in the test's history", async () => {
    const cardId = await createCard();
    const testId = await createCardTest(cardId);

    const run = await mb(["test", "run", "--id", `card-test:${testId}`, "--json"]);

    expect(run.exitCode, run.stderr).toBe(0);
    expect(parseJson(run.stdout, DataTestRunResult)).toEqual({
      status: "passed",
      expectations: [{ name: "no negative totals", type: "empty", status: "passed" }],
      tables: expect.any(Object),
    });
    expect(stoodInFor(parseJson(run.stdout, DataTestRunResult))).toEqual([
      "Order totals",
      "public.orders",
    ]);

    const runs = await mb(["test", "runs", "--id", `card-test:${testId}`, "--json"]);

    expect(runs.exitCode, runs.stderr).toBe(0);
    expect(parseJson(runs.stdout, TestRunListEnvelope)).toEqual({
      data: [runRow(testId, "passed")],
      returned: 1,
      offset: 0,
      limit: 20,
      total: 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("pages through a test's runs newest first, resuming from next_offset", async () => {
    const cardId = await createCard();
    const testId = await createCardTest(cardId);
    await runTest(testId, 0);
    await runTest(testId, 0);

    const first = await mb([
      "test",
      "runs",
      "--id",
      `card-test:${testId}`,
      "--limit",
      "1",
      "--json",
    ]);

    expect(first.exitCode, first.stderr).toBe(0);
    const firstPage = parseJson(first.stdout, TestRunListEnvelope);
    expect(firstPage).toEqual({
      data: [runRow(testId, "passed")],
      returned: 1,
      offset: 0,
      limit: 1,
      total: 2,
      has_more: true,
      next_offset: 1,
    });

    const second = await mb([
      "test",
      "runs",
      "--id",
      `card-test:${testId}`,
      "--limit",
      "1",
      "--offset",
      "1",
      "--json",
    ]);

    expect(second.exitCode, second.stderr).toBe(0);
    const secondPage = parseJson(second.stdout, TestRunListEnvelope);
    expect(secondPage).toEqual({
      data: [runRow(testId, "passed")],
      returned: 1,
      offset: 1,
      limit: 1,
      total: 2,
      has_more: false,
      next_offset: null,
    });
    const ids = [...runIds(firstPage), ...runIds(secondPage)];
    expect(new Set(ids).size).toBe(2);
    expect(ids).toEqual(ids.toSorted((a, b) => b - a));
  });

  it("lists the runs of every card test with --type, and only those in a state with --statuses", async () => {
    const cardId = await createCard();
    const passingId = await createCardTest(cardId);
    const failingId = await createCardTest(cardId, ALWAYS_FAILING_TEST);
    await runTest(passingId, 0);
    await runTest(failingId, 1);

    const all = await mb(["test", "runs", "--type", "card", "--json"]);

    expect(all.exitCode, all.stderr).toBe(0);
    expect(parseJson(all.stdout, TestRunListEnvelope)).toEqual({
      data: [runRow(failingId, "failed"), runRow(passingId, "passed")],
      returned: 2,
      offset: 0,
      limit: 20,
      total: 2,
      has_more: false,
      next_offset: null,
    });

    const failed = await mb([
      "test",
      "runs",
      "--type",
      "card",
      "--statuses",
      "failed,error",
      "--json",
    ]);

    expect(failed.exitCode, failed.stderr).toBe(0);
    expect(parseJson(failed.stdout, TestRunListEnvelope)).toEqual({
      data: [runRow(failingId, "failed")],
      returned: 1,
      offset: 0,
      limit: 20,
      total: 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("exits 1 when an expectation fails, naming the test", async () => {
    const cardId = await createCard();
    const testId = await createCardTest(cardId, ALWAYS_FAILING_TEST);

    const run = await mb(["test", "run", "--id", `card-test:${testId}`]);

    expect(run.exitCode).toBe(1);
    expect(cliErrorMessage(run.stderr)).toBe(`card-test:${testId} failed`);
  });

  async function runFailingCardTest(
    collectionId: number | null = SEEDED.defaultCollectionId,
  ): Promise<DataTestRunCompact> {
    const cardId = await createCard({ ...ORDER_TOTALS_CARD, collection_id: collectionId });
    const testId = await createCardTest(cardId, ALWAYS_FAILING_TEST);
    await runTest(testId, 1);
    const runs = await mb(["test", "runs", "--id", `card-test:${testId}`, "--json"]);
    expect(runs.exitCode, runs.stderr).toBe(0);
    const [listed] = parseJson(runs.stdout, TestRunListEnvelope).data;
    assert(listed !== undefined, "expected the run in the test's history");
    return listed;
  }

  it("gets a failed run by its run id, with the result it stored", async () => {
    const listed = await runFailingCardTest();

    const got = await mb(["test", "get-run", String(listed.id), "--json"]);

    expect(got.exitCode, got.stderr).toBe(0);
    const detail = parseJson(got.stdout, DataTestRunDetailCompact);
    expect(detail).toEqual({
      ...listed,
      result: {
        status: "failed",
        expectations: [
          {
            name: "no rows",
            type: "empty",
            status: "failed",
            columns: [
              { name: "id", database_type: "int4" },
              { name: "total_cents", database_type: "int8" },
            ],
            sample: [{ id: 1, total_cents: 110 }],
            truncated: 0,
          },
        ],
        tables: expect.any(Object),
      },
      can_read_result: true,
    });
    expect(stoodInFor(DataTestRunResult.parse(detail.result))).toEqual([
      "Order totals",
      "public.orders",
    ]);
  });

  it("names the ways past the output cap when the stored result is over it", async () => {
    const listed = await runFailingCardTest();

    const got = await mb(["test", "get-run", String(listed.id), "--json", "--max-bytes", "100"]);

    expect(got.exitCode).toBe(2);
    expect(cliErrorMessage(got.stderr)).toContain(
      `over the 100-byte --max-bytes cap; ${RESULT_OVERSIZE_HINT}`,
    );
    expect(got.stdout).toBe("");
  });

  it("summarizes the stored result of a run under --format text", async () => {
    const listed = await runFailingCardTest();

    const got = await mb(["test", "get-run", String(listed.id), "--format", "text"]);

    expect(got.exitCode, got.stderr).toBe(0);
    expect(got.stdout).toBe(
      [
        `ID       ${listed.id}`,
        `Test     card-test:${listed.test_id}`,
        "Status   failed",
        `Started  ${listed.start_time}`,
        `Ended    ${listed.end_time}`,
        "Result   failed: no rows.",
      ].join("\n"),
    );
  });

  it("refuses a run of a test the caller may not read", async () => {
    const listed = await runFailingCardTest();

    const got = await mbAsLimited(["test", "get-run", String(listed.id)]);

    expect(got.exitCode).toBe(1);
    expect(cliErrorMessage(got.stderr)).toBe("You don't have permissions to do that.");
  });

  it("withholds the stored result from a caller who may read the test but did not start the run", async () => {
    const listed = await runFailingCardTest(null);

    const got = await mbAsLimited(["test", "get-run", String(listed.id), "--json"]);

    expect(got.exitCode, got.stderr).toBe(0);
    expect(parseJson(got.stdout, DataTestRunDetailCompact)).toEqual({
      ...listed,
      result: null,
      can_read_result: false,
    });
  });

  it("exits 2 on a run id that is not an integer", async () => {
    const got = await mb(["test", "get-run", "abc"]);

    expect(got.exitCode).toBe(2);
    expect(cliErrorMessage(got.stderr)).toBe('invalid run id: "abc" (expected integer)');
    expect(got.stdout).toBe("");
  });

  it("exits 1 on a run id the server does not hold", async () => {
    const got = await mb(["test", "get-run", "9999999"]);

    expect(got.exitCode).toBe(1);
    expect(cliErrorMessage(got.stderr)).toBe("Not found: GET /api/ee/data-test-run/9999999.");
  });

  it("deletes a card test, after which it is not found", async () => {
    const cardId = await createCard();
    const testId = await createCardTest(cardId);

    const deleted = await mb(["test", "delete", "--id", `card-test:${testId}`, "--yes", "--json"]);

    expect(deleted.exitCode, deleted.stderr).toBe(0);
    expect(parseJson(deleted.stdout, DeleteResult)).toEqual({
      deleted: true,
      aborted: false,
      id: testId,
    });

    const get = await mb(["test", "get", "--id", `card-test:${testId}`, "--json"]);

    expect(get.exitCode).toBe(1);
    expect(cliErrorMessage(get.stderr)).toBe(`Not found: GET /api/ee/card-test/${testId}.`);
  });
  it("tests a model built with the query builder, naming its result by the column the query names", async () => {
    const cardId = await createCard(ORDER_COUNT_MODEL);
    const testId = await createCardTest(cardId, TWO_ORDERS_TEST);

    const run = await mb(["test", "run", "--id", `card-test:${testId}`, "--json"]);

    expect(run.exitCode, run.stderr).toBe(0);
    const result = parseJson(run.stdout, DataTestRunResult);
    expect(result).toEqual({
      status: "passed",
      expectations: [
        {
          name: "two orders",
          type: "equals",
          status: "passed",
          columns: [{ name: "count", database_type: "int8" }],
          "row-counts": { actual: 1, expected: 1 },
          "extra-rows": [],
          "missing-rows": [],
          "cell-mismatches": [],
          truncated: 0,
        },
      ],
      tables: expect.any(Object),
    });
    expect(stoodInFor(result)).toEqual(["Order count", "public.orders"]);
  });

  it.each([
    [
      "a table the card reads has no input",
      { ...NO_NEGATIVE_TOTALS_TEST, inputs: [] },
      "table(s) with no declared test input: orders. Add an input for each.",
    ],
    [
      "a rows input lacks a column the card reads",
      {
        ...NO_NEGATIVE_TOTALS_TEST,
        inputs: [
          {
            table: { schema: "public", name: "orders" },
            format: "rows",
            columns: [
              { name: "id", cast_type: "INTEGER" },
              { name: "subtotal_cents", cast_type: "BIGINT" },
            ],
            rows: [{ id: 1, subtotal_cents: 100 }],
          },
        ],
      },
      "Test input(s) lack column(s) that the query under test reads: public.orders: tax_cents. Declare each in the input for its table, spelled as the table spells it.",
    ],
    [
      "expectation SQL writes a placeholder other than {{output}}",
      {
        ...NO_NEGATIVE_TOTALS_TEST,
        expectations: [{ type: "empty", name: "e", sql: "SELECT * FROM {{orders}}" }],
      },
      'Expectation "e" uses placeholders a test does not know: {{orders}}. Write {{output}} for the output of the query under test.',
    ],
  ])("refuses to create a card test when %s, saving nothing", async (_case, body, message) => {
    const cardId = await createCard();

    const create = await mb(
      ["test", "create", "--id", `card:${cardId}`, "--json"],
      JSON.stringify(body),
    );

    expect(create.exitCode).toBe(1);
    expect(cliErrorMessage(create.stderr)).toContain(message);
    const list = await mb(["test", "list", "--id", `card:${cardId}`, "--json"]);
    expect(list.exitCode, list.stderr).toBe(0);
    expect(parseJson(list.stdout, TestListEnvelope)).toEqual(EMPTY_LIST);
  });

  it("refuses to test a card with a parameter that needs a value and has no default", async () => {
    const tagId = "6f1d0a8e-2c4b-4e7a-9f3d-0b1c2d3e4f50";
    const cardId = await createCard({
      ...ORDER_TOTALS_CARD,
      name: "Order total by id",
      dataset_query: {
        type: "native",
        database: SEEDED.warehouseDbId,
        native: {
          query:
            "SELECT id, subtotal_cents + tax_cents AS total_cents FROM orders WHERE id = {{oid}}",
          "template-tags": {
            oid: { id: tagId, name: "oid", "display-name": "Oid", type: "number", required: true },
          },
        },
      },
      parameters: [
        {
          id: tagId,
          type: "number/=",
          target: ["variable", ["template-tag", "oid"]],
          name: "Oid",
          slug: "oid",
          required: true,
        },
      ],
    });

    const create = await mb(
      ["test", "create", "--id", `card:${cardId}`, "--json"],
      JSON.stringify(NO_NEGATIVE_TOTALS_TEST),
    );

    expect(create.exitCode).toBe(1);
    expect(cliErrorMessage(create.stderr)).toBe(
      "This card's query has a parameter that needs a value and has no default: oid. Card tests cannot set parameter values.",
    );
  });

  it("refuses a run of a card whose result has two columns of one name", async () => {
    const cardId = await createCard(
      nativeCard("Order ids twice", "SELECT id, subtotal_cents + tax_cents AS id FROM orders"),
    );
    const testId = await createCardTest(cardId, {
      ...NO_NEGATIVE_TOTALS_TEST,
      expectations: [
        { type: "empty", name: "no rows", sql: "SELECT * FROM {{output}} WHERE 1 = 0" },
      ],
    });

    const run = await mb(["test", "run", "--id", `card-test:${testId}`, "--json"]);

    expect(run.exitCode).toBe(1);
    expect(cliErrorMessage(run.stderr)).toBe(
      "The output of the query under test has more than one column named: id. A run stores the output in a table, which cannot hold two columns of one name.",
    );
  });

  it("hides an archived card's tests unless --include-archived, and refuses to run them", async () => {
    const cardId = await createCard();
    const testId = await createCardTest(cardId);
    const archived = await mb(["card", "archive", String(cardId), "--json"]);
    expect(archived.exitCode, archived.stderr).toBe(0);

    const hidden = await mb(["test", "list", "--id", `card:${cardId}`, "--json"]);
    const included = await mb([
      "test",
      "list",
      "--id",
      `card:${cardId}`,
      "--include-archived",
      "--json",
    ]);
    const run = await mb(["test", "run", "--id", `card-test:${testId}`, "--json"]);

    expect([hidden.exitCode, included.exitCode]).toEqual([0, 0]);
    expect(parseJson(hidden.stdout, TestListEnvelope)).toEqual(EMPTY_LIST);
    expect(parseJson(included.stdout, TestListEnvelope)).toEqual({
      data: [listItem(testId, cardId)],
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
    });
    expect(run.exitCode).toBe(1);
    expect(cliErrorMessage(run.stderr)).toBe("The card is archived. Restore it to test it.");
  });
});
