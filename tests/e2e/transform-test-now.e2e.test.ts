import { afterEach, assert, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { DataTestCompact, DataTestRunResult } from "@metabase/client/domain/data-test";
import { parseJson } from "@metabase/client/json";

import { FieldListEnvelope } from "../../packages/cli/src/commands/table/fields";
import { PREFLIGHT_SKIP_REMEDY } from "../../packages/cli/src/output/notice";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { type RunCliResult, cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import {
  DOWNGRADE_REMEDY,
  requirementFailure,
  requireServer,
  requireServerWithout,
} from "./server-gate";

const FIXED_NOW = "2026-10-13T00:00:00Z";

const Created = z.object({ id: z.number().int() });

const TRANSFORM_BODY = {
  name: "Order totals",
  source: {
    type: "query",
    query: {
      type: "native",
      database: SEEDED.warehouseDbId,
      native: { query: "SELECT id, subtotal_cents + tax_cents AS total_cents FROM orders" },
    },
  },
  target: {
    type: "table",
    database: SEEDED.warehouseDbId,
    schema: "public",
    name: "transform_test_order_totals",
  },
};

const TEST_DEFINITION = {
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
};

const LATER_NOW = "2026-12-25T00:00:00Z";

function recentOrdersTransform(createdAtFieldId: number) {
  return {
    name: "Recent order count",
    source: {
      type: "query",
      query: {
        "lib/type": "mbql/query",
        database: SEEDED.warehouseDbId,
        stages: [
          {
            "lib/type": "mbql.stage/mbql",
            "source-table": SEEDED.tables.orders,
            aggregation: [["count", {}]],
            filters: [["time-interval", {}, ["field", {}, createdAtFieldId], -30, "day"]],
          },
        ],
      },
    },
    target: {
      type: "table",
      database: SEEDED.warehouseDbId,
      schema: "public",
      name: "transform_test_recent_order_count",
    },
  };
}

// One order inside the 30 days before FIXED_NOW and one before them; neither is inside the 30 days
// before LATER_NOW or before the real clock.
const RECENT_TEST_DEFINITION = {
  name: "counts the last 30 days of orders",
  inputs: [
    {
      table: { schema: "public", name: "orders" },
      format: "rows",
      columns: [
        { name: "id", cast_type: "INTEGER" },
        { name: "created_at", cast_type: "TIMESTAMPTZ" },
      ],
      rows: [
        { id: 1, created_at: "2026-10-01T00:00:00Z" },
        { id: 2, created_at: "2026-08-01T00:00:00Z" },
      ],
    },
  ],
  expectations: [
    {
      type: "equals",
      name: "one recent order",
      format: "rows",
      columns: [{ name: "count", cast_type: "BIGINT" }],
      rows: [{ count: 1 }],
    },
  ],
};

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

async function createTransform(
  body: typeof TRANSFORM_BODY | ReturnType<typeof recentOrdersTransform> = TRANSFORM_BODY,
): Promise<number> {
  const created = await mb(["transform", "create", "--json"], JSON.stringify(body));
  expect(created.exitCode, created.stderr).toBe(0);
  return parseJson(created.stdout, Created).id;
}

const skipReason = requireServer("test › transform tests › now", ["transformTests"]);

describe.skipIf(skipReason !== null)("test e2e, transform tests, now", () => {
  it("shows a test saved without `now` as on the real clock", async () => {
    const transformId = await createTransform();
    const created = await mb(
      ["test", "create", "--id", `transform:${transformId}`, "--json"],
      JSON.stringify(TEST_DEFINITION),
    );
    expect(created.exitCode, created.stderr).toBe(0);
    const testId = parseJson(created.stdout, Created).id;

    const get = await mb(["test", "get", "--id", `transform-test:${testId}`, "--json"]);

    expect(get.exitCode, get.stderr).toBe(0);
    expect(parseJson(get.stdout, DataTestCompact)).toEqual({
      id: testId,
      name: "total adds tax",
      description: null,
      now: null,
    });
  });
});

const fixedClockSkipReason = requireServer(
  "test › transform tests › now on a server that fixes it",
  ["transformTests", "dataTestFixedClock"],
);

describe.skipIf(fixedClockSkipReason !== null)(
  "test e2e, transform tests, now on a server that fixes it",
  () => {
    async function ordersCreatedAtFieldId(): Promise<number> {
      const fields = await mb([
        "table",
        "fields",
        String(SEEDED.tables.orders),
        "--json",
        "--max-bytes",
        "0",
      ]);
      expect(fields.exitCode, fields.stderr).toBe(0);
      const field = parseJson(fields.stdout, FieldListEnvelope).data.find(
        (row) => row.name === "created_at",
      );
      assert(field !== undefined, "no created_at field on orders");
      return field.id;
    }

    async function createFixedTest(): Promise<number> {
      const transformId = await createTransform(
        recentOrdersTransform(await ordersCreatedAtFieldId()),
      );
      const created = await mb(
        ["test", "create", "--id", `transform:${transformId}`, "--json"],
        JSON.stringify({ ...RECENT_TEST_DEFINITION, now: FIXED_NOW }),
      );
      expect(created.exitCode, created.stderr).toBe(0);
      return parseJson(created.stdout, Created).id;
    }

    it("saves the fixed clock of a test of a transform built without SQL, and shows it in get", async () => {
      const testId = await createFixedTest();

      const get = await mb(["test", "get", "--id", `transform-test:${testId}`, "--json"]);

      expect(get.exitCode, get.stderr).toBe(0);
      expect(parseJson(get.stdout, DataTestCompact)).toEqual({
        id: testId,
        name: "counts the last 30 days of orders",
        description: null,
        now: FIXED_NOW,
      });
    });

    it("shows the fixed clock in the Now row of a text get", async () => {
      const testId = await createFixedTest();

      const get = await mb(["test", "get", "--id", `transform-test:${testId}`, "--format", "text"]);

      expect(get.exitCode, get.stderr).toBe(0);
      expect(get.stdout).toBe(
        `ID           ${testId}\nName         counts the last 30 days of orders\nDescription  \nNow          ${FIXED_NOW}\n`,
      );
    });

    it("runs the transform as of the fixed clock, counting the order inside its 30 days", async () => {
      const testId = await createFixedTest();

      const run = await mb(["test", "run", "--id", `transform-test:${testId}`, "--json"]);

      expect(run.exitCode, run.stderr).toBe(0);
      expect(parseJson(run.stdout, DataTestRunResult)).toEqual({
        status: "passed",
        expectations: [
          {
            name: "one recent order",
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
    });

    it("moves the clock to the moment an update names, and the run reads it", async () => {
      const testId = await createFixedTest();

      const update = await mb(
        ["test", "update", "--id", `transform-test:${testId}`, "--json"],
        JSON.stringify({ now: LATER_NOW }),
      );
      expect(update.exitCode, update.stderr).toBe(0);
      expect(parseJson(update.stdout, DataTestCompact)).toEqual({
        id: testId,
        name: "counts the last 30 days of orders",
        description: null,
        now: LATER_NOW,
      });
      const run = await mb(["test", "run", "--id", `transform-test:${testId}`, "--json"]);

      expect(run.exitCode).toBe(1);
      expect(parseJson(run.stdout, DataTestRunResult)).toEqual({
        status: "failed",
        expectations: [
          {
            name: "one recent order",
            type: "equals",
            status: "failed",
            columns: [{ name: "count", database_type: "int8" }],
            "row-counts": { actual: 1, expected: 1 },
            "extra-rows": [{ count: 0 }],
            "missing-rows": [{ count: 1 }],
            "cell-mismatches": [{ column: "count", expected: 1, actual: 0 }],
            truncated: 0,
          },
        ],
        tables: expect.any(Object),
      });
    });

    it("passes on the server's refusal of a `now` that names no moment", async () => {
      const testId = await createFixedTest();

      const update = await mb(
        ["test", "update", "--id", `transform-test:${testId}`, "--json"],
        JSON.stringify({ now: "yesterday" }),
      );

      expect(update.exitCode).toBe(1);
      expect(cliErrorCategory(update.stderr)).toBe("http");
      expect(cliErrorMessage(update.stderr)).toBe(
        'now: must be an ISO-8601 date-time with an offset, such as 2026-10-13T00:00:00Z, received: "yesterday"',
      );
    });

    it("puts a test back on the real clock when an update sends a null `now`", async () => {
      const testId = await createFixedTest();

      const update = await mb(
        ["test", "update", "--id", `transform-test:${testId}`, "--json"],
        JSON.stringify({ now: null }),
      );

      expect(update.exitCode, update.stderr).toBe(0);
      expect(parseJson(update.stdout, DataTestCompact)).toEqual({
        id: testId,
        name: "counts the last 30 days of orders",
        description: null,
        now: null,
      });
    });

    it("passes on the server's refusal of `now` on a transform written in SQL", async () => {
      const transformId = await createTransform();

      const created = await mb(
        ["test", "create", "--id", `transform:${transformId}`, "--json"],
        JSON.stringify({ ...TEST_DEFINITION, now: FIXED_NOW }),
      );

      expect(created.exitCode).toBe(1);
      expect(cliErrorCategory(created.stderr)).toBe("http");
      expect(cliErrorMessage(created.stderr)).toBe(
        "This test cannot set `now`: its query is written in SQL, or built on a question written in SQL, and `now` does not change the current time inside SQL. Remove `now`, or test a query built without SQL.",
      );
    });
  },
);

const noFixedClockLane = "test › transform tests › now on a server that fixes no clock";
const noFixedClockSkipReason =
  requireServer(noFixedClockLane, ["transformTests"]) ??
  requireServerWithout(noFixedClockLane, ["dataTestFixedClock"]);

describe.skipIf(noFixedClockSkipReason !== null)(
  "test e2e, transform tests, now on a server that fixes no clock",
  () => {
    it("refuses `now` before sending, naming the feature the server lacks", async () => {
      const transformId = await createTransform();

      const created = await mb(
        ["test", "create", "--id", `transform:${transformId}`, "--json"],
        JSON.stringify({ ...TEST_DEFINITION, now: FIXED_NOW }),
      );

      const gap = requirementFailure(["dataTestFixedClock"]);
      assert(gap !== null, "this lane runs only on a server without dataTestFixedClock");
      expect(created.exitCode).toBe(2);
      expect(cliErrorCategory(created.stderr)).toBe("capability");
      expect(cliErrorMessage(created.stderr)).toBe(
        `${gap.detail}\n${DOWNGRADE_REMEDY}\n${PREFLIGHT_SKIP_REMEDY}`,
      );
    });
  },
);
