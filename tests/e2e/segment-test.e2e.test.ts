import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  DATA_TEST_SCHEMAS,
  DataTestCompact,
  DataTestRunResult,
} from "@metabase/client/domain/data-test";
import { SegmentCompact } from "@metabase/client/domain/segment";
import { parseJson } from "@metabase/client/json";

import { DeleteResult } from "../../packages/cli/src/commands/delete-runtime";
import { TestListEnvelope } from "../../packages/cli/src/commands/test/list";
import { TestRunListEnvelope } from "../../packages/cli/src/commands/test/runs";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { type RunCliResult, cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import {
  ONLY_POSITIVE_IDS,
  ONLY_POSITIVE_IDS_RESULT,
  ONLY_POSITIVE_IDS_TEST,
  ORDER_ID_INPUTS,
  POSITIVE_ID_SEGMENT,
} from "./segment-test-fixtures";
import { requireServer } from "./server-gate";

const skipReason = requireServer("test › segment tests", ["segmentTests", "dataTestRuns"]);

const EMPTY_LIST = {
  data: [],
  returned: 0,
  offset: 0,
  total: 0,
  has_more: false,
  next_offset: null,
};

function listOf(testId: number, segmentId: number): object {
  return {
    ...EMPTY_LIST,
    data: [
      {
        test_type: "segment",
        id: testId,
        target_id: segmentId,
        name: "keeps only positive ids",
        description: null,
      },
    ],
    returned: 1,
    total: 1,
  };
}

describe.skipIf(skipReason !== null)("test e2e, segment tests", () => {
  let bootstrap: E2EBootstrap;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function mb(args: string[], stdin?: string): Promise<RunCliResult> {
    const dir = await mkTempConfigHome();
    tempDirs.push(dir);
    return runCli({
      args,
      configHome: dir,
      env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey },
      ...(stdin === undefined ? {} : { stdin }),
    });
  }

  async function createSegment(): Promise<number> {
    const segment = await mb(["segment", "create", "--json"], JSON.stringify(POSITIVE_ID_SEGMENT));
    expect(segment.exitCode, segment.stderr).toBe(0);
    return parseJson(segment.stdout, SegmentCompact).id;
  }

  async function createTest(segmentId: number, body: object): Promise<RunCliResult> {
    return mb(["test", "create", "--id", `segment:${segmentId}`, "--json"], JSON.stringify(body));
  }

  async function createSegmentTest(segmentId: number): Promise<number> {
    const test = await createTest(segmentId, ONLY_POSITIVE_IDS_TEST);
    expect(test.exitCode, test.stderr).toBe(0);
    return parseJson(test.stdout, DataTestCompact).id;
  }

  async function listTests(segmentId: number, flags: string[] = []): Promise<unknown> {
    const list = await mb(["test", "list", "--id", `segment:${segmentId}`, "--json", ...flags]);
    expect(list.exitCode, list.stderr).toBe(0);
    return parseJson(list.stdout, TestListEnvelope);
  }

  it("creates a segment test and lists it under its segment", async () => {
    const segmentId = await createSegment();
    const testId = await createSegmentTest(segmentId);

    expect(await listTests(segmentId)).toEqual(listOf(testId, segmentId));
  });

  it("gets a segment test in full, with its inputs, its expectations and no run yet", async () => {
    const segmentId = await createSegment();
    const testId = await createSegmentTest(segmentId);

    const get = await mb(["test", "get", "--id", `segment-test:${testId}`, "--full", "--json"]);

    expect(get.exitCode, get.stderr).toBe(0);
    expect(parseJson(get.stdout, DATA_TEST_SCHEMAS.segment)).toEqual({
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
      last_run: null,
    });
  });

  it("updates only the fields the body carries, taking the null `now` a get prints", async () => {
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

  it("refuses a fixed clock, saving nothing", async () => {
    const segmentId = await createSegment();

    const create = await createTest(segmentId, {
      ...ONLY_POSITIVE_IDS_TEST,
      now: "2026-10-13T00:00:00Z",
    });

    expect(create.exitCode).toBe(2);
    expect(cliErrorCategory(create.stderr)).toBe("config");
    expect(cliErrorMessage(create.stderr)).toBe("a segment test takes no `now`");
    expect(await listTests(segmentId)).toEqual(EMPTY_LIST);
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
      "The query under test reads table(s) with no declared test input: public.orders. Add an input for each.",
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

    const create = await createTest(segmentId, body);

    expect(create.exitCode).toBe(1);
    expect(cliErrorMessage(create.stderr)).toBe(message);
    expect(await listTests(segmentId)).toEqual(EMPTY_LIST);
  });

  it("hides an archived segment's tests unless --include-archived, and refuses to run them", async () => {
    const segmentId = await createSegment();
    const testId = await createSegmentTest(segmentId);
    const archived = await mb(["segment", "archive", String(segmentId), "--json"]);
    expect(archived.exitCode, archived.stderr).toBe(0);

    expect(await listTests(segmentId)).toEqual(EMPTY_LIST);
    expect(await listTests(segmentId, ["--include-archived"])).toEqual(listOf(testId, segmentId));

    const run = await mb(["test", "run", "--id", `segment-test:${testId}`, "--json"]);

    expect(run.exitCode).toBe(1);
    expect(cliErrorMessage(run.stderr)).toBe("The segment is archived. Restore it to test it.");
  });
});
