import type { DataTestDefinition } from "@metabase/client/domain/data-test";

import { SEEDED } from "./seed/seeded";

export const ORDER_TOTALS_CARD = {
  name: "Order totals",
  display: "table",
  visualization_settings: {},
  collection_id: SEEDED.defaultCollectionId,
  dataset_query: {
    type: "native",
    database: SEEDED.warehouseDbId,
    native: { query: "SELECT id, subtotal_cents + tax_cents AS total_cents FROM orders" },
  },
};

export const ORDER_TOTALS_INPUTS = [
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
];

export const NO_NEGATIVE_TOTALS = [
  {
    type: "empty",
    name: "no negative totals",
    sql: "SELECT * FROM {{output}} WHERE total_cents < 0",
  },
];

export const NO_NEGATIVE_TOTALS_TEST = {
  name: "totals are never negative",
  inputs: ORDER_TOTALS_INPUTS,
  expectations: NO_NEGATIVE_TOTALS,
};

export const PAID_ORDERS = 2;

export const PAID_ORDER_ROWS = {
  columns: [{ name: "status", cast_type: "TEXT" }],
  rows: Array.from({ length: PAID_ORDERS }, () => ({ status: "paid" })),
};

// A test of the seeded orders-by-status card over two paid orders, expecting `paidCount` of them:
// it passes only when `paidCount` is the two the stand-in orders table holds.
export function paidOrdersTest(name: string, paidCount: number): DataTestDefinition<"card"> {
  return {
    name,
    inputs: [
      {
        table: { schema: "public", name: "orders" },
        format: "rows",
        ...PAID_ORDER_ROWS,
      },
    ],
    expectations: [
      {
        type: "equals",
        name: "paid orders",
        format: "rows",
        columns: [
          { name: "status", cast_type: "TEXT" },
          { name: "n", cast_type: "BIGINT" },
        ],
        rows: [{ status: "paid", n: paidCount }],
      },
    ],
  };
}
