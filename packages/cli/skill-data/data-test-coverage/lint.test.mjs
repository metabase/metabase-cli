import { describe, expect, it } from "vitest";

import { lintTest } from "./lint.mjs";

const REF = "transform-test:1";
const TRANSFORM = { kind: "transform" };
const TARGET = { schema: "mart", name: "orders" };
const ORDERS_INPUT = {
  table: { schema: "raw", name: "orders" },
  format: "rows",
  columns: [
    { name: "id", cast_type: "Int32" },
    { name: "total", cast_type: "Float64" },
  ],
  rows: [
    { id: 1, total: 10 },
    { id: 2, total: 20 },
  ],
};

function empty(sql) {
  return { type: "empty", name: "check", sql };
}

function equals(rows) {
  return {
    type: "equals",
    name: "output",
    format: "rows",
    columns: [
      { name: "id", cast_type: "Int32" },
      { name: "total", cast_type: "Float64" },
    ],
    rows,
  };
}

function lint(expectations, { entity = TRANSFORM, target = TARGET, inputs = [ORDERS_INPUT] } = {}) {
  return lintTest(REF, entity, { inputs, expectations }, target);
}

describe("lintTest errors", () => {
  it("passes an empty expectation that reads the transform's target table", () => {
    expect(lint([empty("SELECT o.id FROM mart.orders o WHERE o.total < 0")])).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it("fails an empty expectation that never reads the output", () => {
    expect(lint([empty("SELECT r.id FROM raw.payments r WHERE r.id < 0")]).errors).toEqual([
      'transform-test:1 empty "check" never reads the output, so it passes whatever the entity does',
    ]);
  });

  it("fails an empty expectation with a constant-false WHERE", () => {
    expect(lint([empty("SELECT o.id FROM mart.orders o WHERE 1 = 0")]).errors).toEqual([
      'transform-test:1 empty "check" has a constant-false WHERE, so it can never return a row',
    ]);
  });

  it("reads a WHERE that only starts with 0 as a real condition", () => {
    expect(
      lint([empty("SELECT c.n FROM (SELECT count() AS n FROM mart.orders) c WHERE 0 = c.n")])
        .errors,
    ).toEqual([]);
  });

  it("asks a card's empty expectation to read {{output}}", () => {
    const card = { entity: { kind: "question" }, target: null };
    expect(lint([empty("SELECT * FROM {{ output }} o WHERE o.total < 0")], card).errors).toEqual(
      [],
    );
    expect(lint([empty("SELECT * FROM raw.orders o WHERE o.total < 0")], card).errors).toEqual([
      'transform-test:1 empty "check" never reads the output, so it passes whatever the entity does',
    ]);
  });

  it("asks an action's empty expectation to read a table the action modifies", () => {
    const action = { entity: { kind: "action" }, target: null };
    expect(lint([empty("SELECT o.id FROM raw.orders o WHERE o.total < 0")], action).errors).toEqual(
      [],
    );
  });

  it("fails a sql input that reads a real table", () => {
    const snapshot = { table: ORDERS_INPUT.table, format: "sql", sql: "SELECT * FROM raw.orders" };
    expect(lint([], { inputs: [snapshot] }).errors).toEqual([
      "transform-test:1 sql input for orders reads the real table raw.orders: its rows drift with live data, so cast them as rows",
    ]);
  });

  it.each([
    ["a table function", "SELECT number AS id FROM numbers(4)"],
    ["a subquery of literals", "SELECT * FROM (SELECT 1 AS id)"],
    ["a CTE", "WITH g AS (SELECT number AS id FROM numbers(4)) SELECT * FROM g"],
    ["a comment", "-- one row per day from the start date\nSELECT 1 AS id"],
    ["a string literal", "SELECT 1 AS id, 'moved from backlog' AS note"],
    [
      "a recursive CTE with a column list",
      "WITH RECURSIVE s(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM s WHERE n < 4) SELECT n AS id FROM s",
    ],
    ["MySQL's DUAL", "SELECT 1 AS id FROM DUAL"],
    ["ClickHouse's system.one", "SELECT 1 AS id FROM system.one"],
    ["ClickHouse's system.numbers", "SELECT number AS id FROM system.numbers LIMIT 4"],
    ["EXTRACT", "SELECT EXTRACT(YEAR FROM d) AS id FROM (SELECT DATE '2026-01-01' AS d)"],
    ["TRIM", "SELECT TRIM(BOTH ' ' FROM s) AS id FROM (SELECT ' 1 ' AS s)"],
  ])("lets a sql input generate rows with %s", (_shape, sql) => {
    const generated = { table: ORDERS_INPUT.table, format: "sql", sql };
    expect(lint([], { inputs: [generated] }).errors).toEqual([]);
  });

  it.each([
    ["behind a CTE", "WITH g AS (SELECT id FROM raw.orders) SELECT * FROM g"],
    ["in a subquery", "SELECT * FROM (SELECT id FROM raw.orders) o"],
    ["in a scalar subquery", "SELECT (SELECT max(id) FROM raw.orders) AS id"],
    ["beside an EXTRACT", "SELECT EXTRACT(YEAR FROM o.d) AS id FROM raw.orders o"],
  ])("still finds a real table %s", (_shape, sql) => {
    const snapshot = { table: ORDERS_INPUT.table, format: "sql", sql };
    expect(lint([], { inputs: [snapshot] }).errors).toEqual([
      "transform-test:1 sql input for orders reads the real table raw.orders: its rows drift with live data, so cast them as rows",
    ]);
  });

  it.each([
    ["WHERE false", "SELECT o.id FROM mart.orders o WHERE false"],
    ["WHERE 0", "SELECT o.id FROM mart.orders o WHERE 0"],
  ])("fails an empty expectation with %s", (_shape, sql) => {
    expect(lint([empty(sql)]).errors).toEqual([
      'transform-test:1 empty "check" has a constant-false WHERE, so it can never return a row',
    ]);
  });

  it.each([
    [
      "a transform's target table in a comment",
      TRANSFORM,
      TARGET,
      "-- mart.orders\nSELECT 1 WHERE 1 < 0",
    ],
    ["{{output}} in a comment", { kind: "question" }, null, "-- {{output}}\nSELECT 1 WHERE 1 < 0"],
  ])("does not count %s as reading the output", (_shape, entity, target, sql) => {
    expect(lint([empty(sql)], { entity, target }).errors).toEqual([
      'transform-test:1 empty "check" never reads the output, so it passes whatever the entity does',
    ]);
  });

  it("fails an action's empty expectation that reads none of the tables it modifies", () => {
    const action = { entity: { kind: "action" }, target: null };
    expect(lint([empty("SELECT p.id FROM raw.payments p WHERE p.id < 0")], action).errors).toEqual([
      'transform-test:1 empty "check" never reads the output, so it passes whatever the entity does',
    ]);
  });
});

describe("lintTest warnings", () => {
  it.each([0.30000000000000004, 0.7999999999])(
    "warns on %s, an expected float printed from arithmetic",
    (value) => {
      expect(lint([equals([{ id: 1, total: value }])]).warnings).toEqual([
        `transform-test:1 equals "output" expects ${value}, a float printed from arithmetic: derive it by hand`,
      ]);
    },
  );

  it("warns on an equals that repeats an input's rows, in any order", () => {
    expect(
      lint([
        equals([
          { id: 2, total: 20 },
          { id: 1, total: 10 },
        ]),
      ]).warnings,
    ).toEqual([
      'transform-test:1 equals "output" repeats an input\'s rows, so it proves only that they pass through',
    ]);
  });

  it("does not warn on derived rows", () => {
    expect(lint([equals([{ id: 1, total: 0.3 }])])).toEqual({ errors: [], warnings: [] });
  });
});
