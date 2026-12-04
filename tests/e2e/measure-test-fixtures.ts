import type { MeasureCreateInput } from "@metabase/client/domain/measure";

import { SEEDED } from "./seed/seeded";
import { requireRelease, requireServer } from "./server-gate";

export const POSITIVE_ID_COUNT_MEASURE: MeasureCreateInput = {
  name: "Positive id order count",
  table_id: SEEDED.tables.orders,
  definition: {
    database: SEEDED.warehouseDbId,
    type: "query",
    query: {
      "source-table": SEEDED.tables.orders,
      aggregation: [["count-where", [">", ["field", SEEDED.fields.ordersId, null], 0]]],
    },
  },
};

export const ORDER_ID_INPUTS = [
  {
    table: { schema: "public", name: "orders" },
    format: "rows",
    columns: [{ name: "id", cast_type: "INTEGER" }],
    rows: [{ id: 1 }, { id: 0 }, { id: 2 }],
  },
];

export const TWO_POSITIVE_IDS = [
  {
    type: "equals",
    name: "two positive ids",
    format: "rows",
    columns: [{ name: "result", cast_type: "BIGINT" }],
    rows: [{ result: 2 }],
  },
];

export const TWO_POSITIVE_IDS_TEST = {
  name: "counts only positive ids",
  inputs: ORDER_ID_INPUTS,
  expectations: TWO_POSITIVE_IDS,
};

export const TWO_POSITIVE_IDS_RESULT = {
  name: "two positive ids",
  type: "equals",
  status: "passed",
  columns: [{ name: "result", database_type: "numeric" }],
  "row-counts": { actual: 1, expected: 1 },
  "extra-rows": [],
  "missing-rows": [],
  "cell-mismatches": [],
  truncated: 0,
};

// A head image counts as newer than every release, even one built before the measure test API.
export function requireMeasureTests(lane: string): string | null {
  return requireRelease(lane) ?? requireServer(lane, ["measureTests", "dataTestRuns"]);
}
