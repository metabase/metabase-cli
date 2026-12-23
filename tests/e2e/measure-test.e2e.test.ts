import { beforeAll, describe, expect, it } from "vitest";

import {
  DATA_TEST_SCHEMAS,
  DataTestCompact,
  DataTestRunResult,
} from "@metabase/client/domain/data-test";
import { MeasureCompact } from "@metabase/client/domain/measure";
import { parseJson } from "@metabase/client/json";

import { DeleteResult } from "../../packages/cli/src/commands/delete-runtime";
import { TestRunListEnvelope } from "../../packages/cli/src/commands/test/runs";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import {
  EMPTY_TEST_LIST,
  entityTests,
  neverRunReadKeys,
  ORDERS_SUBJECT_TABLE,
  testListOf,
  whenSent,
} from "./data-test-cli";
import { type RunCliResult, runCliAsAdmin } from "./run-cli";
import {
  ORDER_ID_INPUTS,
  POSITIVE_ID_COUNT_MEASURE,
  TWO_POSITIVE_IDS,
  TWO_POSITIVE_IDS_RESULT,
  TWO_POSITIVE_IDS_TEST,
} from "./measure-test-fixtures";
import { requireServer } from "./server-gate";

const skipReason = requireServer("test › measure tests", ["measureTests", "dataTestRuns"]);

function listOf(testId: number, measureId: number): object {
  return testListOf("measure", "counts only positive ids", testId, measureId);
}

describe.skipIf(skipReason !== null)("test e2e, measure tests", () => {
  let bootstrap: E2EBootstrap;

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  function mb(args: string[], stdin?: string): Promise<RunCliResult> {
    return runCliAsAdmin(bootstrap, args, stdin);
  }

  async function createMeasure(): Promise<number> {
    const measure = await mb(
      ["measure", "create", "--json"],
      JSON.stringify(POSITIVE_ID_COUNT_MEASURE),
    );
    expect(measure.exitCode, measure.stderr).toBe(0);
    return parseJson(measure.stdout, MeasureCompact).id;
  }

  async function archiveMeasure(measureId: number): Promise<void> {
    const archived = await mb(["measure", "archive", String(measureId), "--json"]);
    expect(archived.exitCode, archived.stderr).toBe(0);
  }

  const tests = entityTests(mb, "measure");

  function createMeasureTest(measureId: number): Promise<number> {
    return tests.createId(measureId, TWO_POSITIVE_IDS_TEST);
  }

  it("creates a measure test and lists it under its measure", async () => {
    const measureId = await createMeasure();
    const testId = await createMeasureTest(measureId);

    expect(await tests.list(measureId)).toEqual(listOf(testId, measureId));
  });

  it("gets a measure test in full, with its inputs, its expectations and no run yet", async () => {
    const measureId = await createMeasure();
    const testId = await createMeasureTest(measureId);

    const get = await mb(["test", "get", "--id", `measure-test:${testId}`, "--full", "--json"]);

    expect(get.exitCode, get.stderr).toBe(0);
    const test = parseJson(get.stdout, DATA_TEST_SCHEMAS.measure);
    expect(test).toEqual({
      id: testId,
      entity_id: expect.any(String),
      measure_id: measureId,
      creator_id: expect.any(Number),
      name: "counts only positive ids",
      description: null,
      now: null,
      inputs: ORDER_ID_INPUTS,
      expectations: TWO_POSITIVE_IDS,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      table: whenSent(test["table"], ORDERS_SUBJECT_TABLE),
      ...neverRunReadKeys("measure"),
    });
  });

  it("renames a measure test, taking the null `now` a get prints", async () => {
    const testId = await createMeasureTest(await createMeasure());

    const update = await mb(
      ["test", "update", "--id", `measure-test:${testId}`, "--json"],
      JSON.stringify({ name: "renamed", now: null }),
    );

    expect(update.exitCode, update.stderr).toBe(0);
    expect(parseJson(update.stdout, DataTestCompact)).toEqual({
      id: testId,
      name: "renamed",
      description: null,
      now: null,
    });
  });

  it("runs a measure test on the one value its measure computes", async () => {
    const testId = await createMeasureTest(await createMeasure());

    const run = await mb(["test", "run", "--id", `measure-test:${testId}`, "--json"]);

    expect(run.exitCode, run.stderr).toBe(0);
    const result = parseJson(run.stdout, DataTestRunResult);
    expect(result).toEqual({
      status: "passed",
      expectations: [TWO_POSITIVE_IDS_RESULT],
      tables: expect.any(Object),
    });
    expect(Object.values(result.tables).toSorted()).toEqual([
      "Positive id order count",
      "public.orders",
    ]);
  });

  it("lists a measure test's run in the test's history", async () => {
    const testId = await createMeasureTest(await createMeasure());
    const run = await mb(["test", "run", "--id", `measure-test:${testId}`, "--json"]);
    expect(run.exitCode, run.stderr).toBe(0);

    const runs = await mb(["test", "runs", "--id", `measure-test:${testId}`, "--json"]);

    expect(runs.exitCode, runs.stderr).toBe(0);
    expect(parseJson(runs.stdout, TestRunListEnvelope)).toEqual({
      data: [
        {
          id: expect.any(Number),
          test_type: "measure",
          test_id: testId,
          initiated_by: expect.any(Number),
          start_time: expect.any(String),
          end_time: expect.any(String),
          status: "passed",
        },
      ],
      returned: 1,
      offset: 0,
      limit: 20,
      total: 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("deletes a measure test, after which it is not found", async () => {
    const testId = await createMeasureTest(await createMeasure());

    const deleted = await mb([
      "test",
      "delete",
      "--id",
      `measure-test:${testId}`,
      "--yes",
      "--json",
    ]);

    expect(deleted.exitCode, deleted.stderr).toBe(0);
    expect(parseJson(deleted.stdout, DeleteResult)).toEqual({
      deleted: true,
      aborted: false,
      id: testId,
    });

    const get = await mb(["test", "get", "--id", `measure-test:${testId}`, "--json"]);

    expect(get.exitCode).toBe(1);
    expect(cliErrorCategory(get.stderr)).toBe("http");
    expect(cliErrorMessage(get.stderr)).toBe(`Not found: GET /api/ee/measure-test/${testId}.`);
  });

  it.each([
    [
      "the measure's table has no input",
      { ...TWO_POSITIVE_IDS_TEST, inputs: [] },
      "table(s) with no declared test input: public.orders. Add an input for each.",
    ],
    [
      "a rows input lacks the column the aggregation reads",
      {
        ...TWO_POSITIVE_IDS_TEST,
        inputs: [
          {
            table: { schema: "public", name: "orders" },
            format: "rows",
            columns: [{ name: "subtotal_cents", cast_type: "BIGINT" }],
            rows: [{ subtotal_cents: 100 }],
          },
        ],
      },
      "Test input(s) lack column(s) that the query under test reads: public.orders: id. Declare each in the input for its table, spelled as the table spells it.",
    ],
  ])("refuses to create a measure test when %s, saving nothing", async (_case, body, message) => {
    const measureId = await createMeasure();

    const create = await tests.create(measureId, body);

    expect(create.exitCode).toBe(1);
    expect(cliErrorCategory(create.stderr)).toBe("http");
    expect(cliErrorMessage(create.stderr)).toContain(message);
    expect(await tests.list(measureId)).toEqual(EMPTY_TEST_LIST);
  });

  it("hides an archived measure's tests unless --include-archived", async () => {
    const measureId = await createMeasure();
    const testId = await createMeasureTest(measureId);
    await archiveMeasure(measureId);

    expect(await tests.list(measureId)).toEqual(EMPTY_TEST_LIST);
    expect(await tests.list(measureId, ["--include-archived"])).toEqual(listOf(testId, measureId));
  });

  it("refuses to run the test of an archived measure", async () => {
    const measureId = await createMeasure();
    const testId = await createMeasureTest(measureId);
    await archiveMeasure(measureId);

    const run = await mb(["test", "run", "--id", `measure-test:${testId}`, "--json"]);

    expect(run.exitCode).toBe(1);
    expect(cliErrorCategory(run.stderr)).toBe("http");
    expect(cliErrorMessage(run.stderr)).toBe("The measure is archived. Restore it to test it.");
  });
});
