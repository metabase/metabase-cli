import { beforeAll, describe, expect, it } from "vitest";

import {
  DATA_TEST_SCHEMAS,
  DataTestCompact,
  DataTestRunResult,
} from "@metabase/client/domain/data-test";
import { SegmentCompact } from "@metabase/client/domain/segment";
import { parseJson } from "@metabase/client/json";

import { DeleteResult } from "../../packages/cli/src/commands/delete-runtime";
import { TestRunListEnvelope } from "../../packages/cli/src/commands/test/runs";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorMessage } from "./cli-error";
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
  ONLY_POSITIVE_IDS,
  ONLY_POSITIVE_IDS_RESULT,
  ONLY_POSITIVE_IDS_TEST,
  ORDER_ID_INPUTS,
  POSITIVE_ID_SEGMENT,
} from "./segment-test-fixtures";
import { requireServer } from "./server-gate";

const skipReason = requireServer("test › segment tests", ["segmentTests", "dataTestRuns"]);

function listOf(testId: number, segmentId: number): object {
  return testListOf("segment", "keeps only positive ids", testId, segmentId);
}

describe.skipIf(skipReason !== null)("test e2e, segment tests", () => {
  let bootstrap: E2EBootstrap;

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  function mb(args: string[], stdin?: string): Promise<RunCliResult> {
    return runCliAsAdmin(bootstrap, args, stdin);
  }

  async function createSegment(): Promise<number> {
    const segment = await mb(["segment", "create", "--json"], JSON.stringify(POSITIVE_ID_SEGMENT));
    expect(segment.exitCode, segment.stderr).toBe(0);
    return parseJson(segment.stdout, SegmentCompact).id;
  }

  const tests = entityTests(mb, "segment");

  function createSegmentTest(segmentId: number): Promise<number> {
    return tests.createId(segmentId, ONLY_POSITIVE_IDS_TEST);
  }

  it("creates a segment test and lists it under its segment", async () => {
    const segmentId = await createSegment();
    const testId = await createSegmentTest(segmentId);

    expect(await tests.list(segmentId)).toEqual(listOf(testId, segmentId));
  });

  it("gets a segment test in full, with its inputs, its expectations and no run yet", async () => {
    const segmentId = await createSegment();
    const testId = await createSegmentTest(segmentId);

    const get = await mb(["test", "get", "--id", `segment-test:${testId}`, "--full", "--json"]);

    expect(get.exitCode, get.stderr).toBe(0);
    const test = parseJson(get.stdout, DATA_TEST_SCHEMAS.segment);
    expect(test).toEqual({
      id: testId,
      entity_id: expect.any(String),
      segment_id: segmentId,
      creator_id: expect.any(Number),
      name: "keeps only positive ids",
      description: null,
      now: null,
      inputs: ORDER_ID_INPUTS,
      expectations: ONLY_POSITIVE_IDS,
      created_at: expect.any(String),
      updated_at: expect.any(String),
      table: whenSent(test["table"], ORDERS_SUBJECT_TABLE),
      ...neverRunReadKeys("segment"),
    });
  });

  it("renames a segment test, taking the null `now` a get prints", async () => {
    const testId = await createSegmentTest(await createSegment());

    const update = await mb(
      ["test", "update", "--id", `segment-test:${testId}`, "--json"],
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

  it("runs a segment test on the rows its segment keeps, and lists the run in the test's history", async () => {
    const testId = await createSegmentTest(await createSegment());

    const run = await mb(["test", "run", "--id", `segment-test:${testId}`, "--json"]);

    expect(run.exitCode, run.stderr).toBe(0);
    const result = parseJson(run.stdout, DataTestRunResult);
    expect(result).toEqual({
      status: "passed",
      expectations: [ONLY_POSITIVE_IDS_RESULT],
      tables: expect.any(Object),
    });
    expect(Object.values(result.tables).toSorted()).toEqual([
      "Positive id orders",
      "public.orders",
    ]);

    const runs = await mb(["test", "runs", "--id", `segment-test:${testId}`, "--json"]);

    expect(runs.exitCode, runs.stderr).toBe(0);
    expect(parseJson(runs.stdout, TestRunListEnvelope)).toEqual({
      data: [
        {
          id: expect.any(Number),
          test_type: "segment",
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

  it("deletes a segment test, after which it is not found", async () => {
    const testId = await createSegmentTest(await createSegment());

    const deleted = await mb([
      "test",
      "delete",
      "--id",
      `segment-test:${testId}`,
      "--yes",
      "--json",
    ]);

    expect(deleted.exitCode, deleted.stderr).toBe(0);
    expect(parseJson(deleted.stdout, DeleteResult)).toEqual({
      deleted: true,
      aborted: false,
      id: testId,
    });

    const get = await mb(["test", "get", "--id", `segment-test:${testId}`, "--json"]);

    expect(get.exitCode).toBe(1);
    expect(cliErrorMessage(get.stderr)).toBe(`Not found: GET /api/ee/segment-test/${testId}.`);
  });

  it.each([
    [
      "the segment's table has no input",
      { ...ONLY_POSITIVE_IDS_TEST, inputs: [] },
      "table(s) with no declared test input: public.orders. Add an input for each.",
    ],
    [
      "a rows input lacks the column the filter reads",
      {
        ...ONLY_POSITIVE_IDS_TEST,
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
  ])("refuses to create a segment test when %s, saving nothing", async (_case, body, message) => {
    const segmentId = await createSegment();

    const create = await tests.create(segmentId, body);

    expect(create.exitCode).toBe(1);
    expect(cliErrorMessage(create.stderr)).toContain(message);
    expect(await tests.list(segmentId)).toEqual(EMPTY_TEST_LIST);
  });

  it("hides an archived segment's tests unless --include-archived, and refuses to run them", async () => {
    const segmentId = await createSegment();
    const testId = await createSegmentTest(segmentId);
    const archived = await mb(["segment", "archive", String(segmentId), "--json"]);
    expect(archived.exitCode, archived.stderr).toBe(0);

    expect(await tests.list(segmentId)).toEqual(EMPTY_TEST_LIST);
    expect(await tests.list(segmentId, ["--include-archived"])).toEqual(listOf(testId, segmentId));

    const run = await mb(["test", "run", "--id", `segment-test:${testId}`, "--json"]);

    expect(run.exitCode).toBe(1);
    expect(cliErrorMessage(run.stderr)).toBe("The segment is archived. Restore it to test it.");
  });
});
