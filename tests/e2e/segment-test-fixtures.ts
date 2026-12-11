import type { SegmentCreateInput } from "@metabase/client/domain/segment";

import { SEEDED } from "./seed/seeded";

export const POSITIVE_ID_SEGMENT: SegmentCreateInput = {
  name: "Positive id orders",
  table_id: SEEDED.tables.orders,
  definition: {
    database: SEEDED.warehouseDbId,
    type: "query",
    query: {
      "source-table": SEEDED.tables.orders,
      filter: [">", ["field", SEEDED.fields.ordersId, null], 0],
    },
  },
};

export const ORDER_ID_INPUTS = [
  {
    table: { schema: "public", name: "orders" },
    format: "rows",
    columns: [{ name: "id", cast_type: "INTEGER" }],
    rows: [{ id: 1 }, { id: 0 }],
  },
];

export const ONLY_POSITIVE_IDS = [
  {
    type: "equals",
    name: "only the positive id",
    format: "rows",
    columns: [{ name: "id", cast_type: "INTEGER" }],
    rows: [{ id: 1 }],
  },
];

export const ONLY_POSITIVE_IDS_TEST = {
  name: "keeps only positive ids",
  inputs: ORDER_ID_INPUTS,
  expectations: ONLY_POSITIVE_IDS,
};

export const ONLY_POSITIVE_IDS_RESULT = {
  name: "only the positive id",
  type: "equals",
  status: "passed",
  columns: [{ name: "id", database_type: "int4" }],
  "row-counts": { actual: 1, expected: 1 },
  "extra-rows": [],
  "missing-rows": [],
  "cell-mismatches": [],
  truncated: 0,
};
