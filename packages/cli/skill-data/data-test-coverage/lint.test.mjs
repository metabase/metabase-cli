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

const NEVER_READS =
  'transform-test:1 empty "check" never reads the output, so it passes whatever the entity does';
const CONSTANT_FALSE =
  'transform-test:1 empty "check" has a constant-false WHERE, so it can never return a row';

function readsRealTable(table) {
  return `transform-test:1 sql input for orders reads the real table ${table}: its rows drift with live data, so cast them as rows`;
}

function sqlInput(sql) {
  return { table: ORDERS_INPUT.table, format: "sql", sql };
}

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
    expect(lint([empty("SELECT r.id FROM raw.payments r WHERE r.id < 0")])).toEqual({
      errors: [
        'transform-test:1 empty "check" never reads the output, so it passes whatever the entity does',
      ],
      warnings: [],
    });
  });

  it("fails an empty expectation with a constant-false WHERE", () => {
    expect(lint([empty("SELECT o.id FROM mart.orders o WHERE 1 = 0")])).toEqual({
      errors: [
        'transform-test:1 empty "check" has a constant-false WHERE, so it can never return a row',
      ],
      warnings: [],
    });
  });

  it("reads a WHERE that only starts with 0 as a real condition", () => {
    expect(
      lint([empty("SELECT c.n FROM (SELECT count() AS n FROM mart.orders) c WHERE 0 = c.n")]),
    ).toEqual({ errors: [], warnings: [] });
  });

  it("asks a card's empty expectation to read {{output}}", () => {
    const card = { entity: { kind: "question" }, target: null };
    expect(lint([empty("SELECT * FROM {{ output }} o WHERE o.total < 0")], card)).toEqual({
      errors: [],
      warnings: [],
    });
    expect(lint([empty("SELECT * FROM raw.orders o WHERE o.total < 0")], card)).toEqual({
      errors: [
        'transform-test:1 empty "check" never reads the output, so it passes whatever the entity does',
      ],
      warnings: [],
    });
  });

  it("asks an action's empty expectation to read a table the action modifies", () => {
    const action = { entity: { kind: "action" }, target: null };
    expect(lint([empty("SELECT o.id FROM raw.orders o WHERE o.total < 0")], action)).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it("fails a sql input that reads a real table", () => {
    const snapshot = { table: ORDERS_INPUT.table, format: "sql", sql: "SELECT * FROM raw.orders" };
    expect(lint([], { inputs: [snapshot] })).toEqual({
      errors: [
        "transform-test:1 sql input for orders reads the real table raw.orders: its rows drift with live data, so cast them as rows",
      ],
      warnings: [],
    });
  });

  it.each([
    ["a table function", "SELECT number AS id FROM numbers(4)"],
    ["a subquery of literals", "SELECT * FROM (SELECT 1 AS id)"],
    ["a CTE", "WITH g AS (SELECT number AS id FROM numbers(4)) SELECT * FROM g"],
    ["a FROM inside a comment", "-- one row per day from the start date\nSELECT 1 AS id"],
    ["a FROM inside a string literal", "SELECT 1 AS id, 'moved from backlog' AS note"],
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
    expect(lint([], { inputs: [generated] })).toEqual({ errors: [], warnings: [] });
  });

  it.each([
    ["behind a CTE", "WITH g AS (SELECT id FROM raw.orders) SELECT * FROM g"],
    ["in a subquery", "SELECT * FROM (SELECT id FROM raw.orders) o"],
    ["in a scalar subquery", "SELECT (SELECT max(id) FROM raw.orders) AS id"],
    ["beside an EXTRACT", "SELECT EXTRACT(YEAR FROM o.d) AS id FROM raw.orders o"],
  ])("still finds a real table %s", (_shape, sql) => {
    const snapshot = { table: ORDERS_INPUT.table, format: "sql", sql };
    expect(lint([], { inputs: [snapshot] })).toEqual({
      errors: [
        "transform-test:1 sql input for orders reads the real table raw.orders: its rows drift with live data, so cast them as rows",
      ],
      warnings: [],
    });
  });

  it.each([
    ["WHERE false", "SELECT o.id FROM mart.orders o WHERE false"],
    ["WHERE 0", "SELECT o.id FROM mart.orders o WHERE 0"],
  ])("fails an empty expectation with %s", (_shape, sql) => {
    expect(lint([empty(sql)])).toEqual({
      errors: [
        'transform-test:1 empty "check" has a constant-false WHERE, so it can never return a row',
      ],
      warnings: [],
    });
  });

  it.each([
    [
      "a transform's target table in a comment",
      TRANSFORM,
      TARGET,
      "-- mart.orders\nSELECT p.id FROM raw.payments p WHERE p.id < 0",
    ],
    [
      "{{output}} in a comment",
      { kind: "question" },
      null,
      "-- {{output}}\nSELECT p.id FROM raw.payments p WHERE p.id < 0",
    ],
  ])("does not count %s as reading the output", (_shape, entity, target, sql) => {
    expect(lint([empty(sql)], { entity, target })).toEqual({
      errors: [
        'transform-test:1 empty "check" never reads the output, so it passes whatever the entity does',
      ],
      warnings: [],
    });
  });

  it("fails an action's empty expectation that reads none of the tables it modifies", () => {
    const action = { entity: { kind: "action" }, target: null };
    expect(lint([empty("SELECT p.id FROM raw.payments p WHERE p.id < 0")], action)).toEqual({
      errors: [
        'transform-test:1 empty "check" never reads the output, so it passes whatever the entity does',
      ],
      warnings: [],
    });
  });

  it.each([
    [
      "raw.orders, an input named like the target table",
      [ORDERS_INPUT],
      "SELECT o.id FROM raw.orders o WHERE o.total < 0",
    ],
    [
      "raw.orders_raw, an input whose name contains the target's",
      [{ ...ORDERS_INPUT, table: { schema: "raw", name: "orders_raw" } }],
      "SELECT o.id FROM raw.orders_raw o WHERE o.total < 0",
    ],
    [
      "raw.payments, under a column alias named like the target",
      [ORDERS_INPUT],
      "SELECT count(*) AS orders FROM raw.payments HAVING count(*) < 0",
    ],
  ])("fails an empty expectation that reads only %s", (_shape, inputs, sql) => {
    expect(lint([empty(sql)], { inputs })).toEqual({ errors: [NEVER_READS], warnings: [] });
  });

  it("counts a target table written in upper case as reading the output", () => {
    expect(lint([empty("SELECT O.ID FROM MART.ORDERS O WHERE O.TOTAL < 0")])).toEqual({
      errors: [],
      warnings: [],
    });
  });

  it("counts an unqualified read of a target with no schema as reading the output", () => {
    const inputs = [{ ...ORDERS_INPUT, table: { schema: null, name: "payments" } }];
    const target = { schema: null, name: "orders" };
    expect(
      lint([empty("SELECT o.id FROM orders o WHERE o.total < 0")], { inputs, target }),
    ).toEqual({ errors: [], warnings: [] });
  });

  it("does not count a target table in a block comment as reading the output", () => {
    expect(
      lint([empty("/* mart.orders */ SELECT p.id FROM raw.payments p WHERE p.id < 0")]),
    ).toEqual({
      errors: [NEVER_READS],
      warnings: [],
    });
  });

  it.each([
    ["WHERE (1 = 0)", "SELECT o.id FROM mart.orders o WHERE (1 = 0)"],
    ["WHERE 0 = 1", "SELECT o.id FROM mart.orders o WHERE 0 = 1"],
    ["WHERE 1 = 2", "SELECT o.id FROM mart.orders o WHERE 1 = 2"],
    ["WHERE NOT TRUE", "SELECT o.id FROM mart.orders o WHERE NOT TRUE"],
    ["WHERE 1 <> 1", "SELECT o.id FROM mart.orders o WHERE 1 <> 1"],
    [
      "a constant-false term after AND",
      "SELECT o.id FROM mart.orders o WHERE o.total > 0 AND 1 = 0",
    ],
  ])("fails an empty expectation whose WHERE can never hold: %s", (_shape, sql) => {
    expect(lint([empty(sql)])).toEqual({ errors: [CONSTANT_FALSE], warnings: [] });
  });

  it.each([
    ["AND", "SELECT o.id FROM mart.orders o WHERE 1 = 0 AND o.total > 0"],
    ["GROUP BY", "SELECT o.id FROM mart.orders o WHERE false GROUP BY o.id"],
    ["a closing parenthesis", "SELECT s.id FROM (SELECT o.id FROM mart.orders o WHERE 0) s"],
    ["a semicolon", "SELECT o.id FROM mart.orders o WHERE false;"],
  ])("fails a constant-false WHERE ended by %s", (_shape, sql) => {
    expect(lint([empty(sql)])).toEqual({ errors: [CONSTANT_FALSE], warnings: [] });
  });

  it("does not read a constant-false WHERE in a comment", () => {
    expect(
      lint([empty("SELECT o.id FROM mart.orders o WHERE o.total < 0 -- not WHERE false")]),
    ).toEqual({ errors: [], warnings: [] });
  });

  it.each([
    ["named in double quotes", 'SELECT o.id FROM "raw"."orders" o', "raw.orders"],
    ["named in backticks", "SELECT o.id FROM `orders` o", "orders"],
    ["after a comma in FROM", "SELECT t.id FROM (SELECT 1 AS id) t, orders", "orders"],
    [
      "read inside a CTE of its own name",
      "WITH orders AS (SELECT * FROM orders WHERE id < 5) SELECT * FROM orders",
      "orders",
    ],
    [
      "after JOIN",
      "SELECT g.id FROM (SELECT 1 AS id) g JOIN raw.orders o ON o.id = g.id",
      "raw.orders",
    ],
  ])("finds a real table %s", (_shape, sql, table) => {
    expect(lint([], { inputs: [sqlInput(sql)] })).toEqual({
      errors: [readsRealTable(table)],
      warnings: [],
    });
  });

  it.each([
    [
      "JOIN LATERAL",
      "SELECT a.n AS id FROM generate_series(1, 3) a(n) JOIN LATERAL generate_series(1, a.n) b(m) ON true",
    ],
    [
      "IS DISTINCT FROM a column",
      "SELECT v.id FROM (VALUES (1, 1), (2, NULL)) v(id, prev) WHERE v.id IS DISTINCT FROM v.prev",
    ],
    ["a dollar-quoted string", "SELECT 1 AS id, $$moved from backlog$$ AS note"],
    ["a double-quoted identifier", 'SELECT 1 AS id, 2 AS "carried from orders"'],
    [
      "the FROM inside SUBSTRING",
      "SELECT SUBSTRING(s FROM start_at FOR 2) AS id FROM (SELECT 'x1' AS s, 1 AS start_at) t",
    ],
    ["ClickHouse's system.numbers_mt", "SELECT number AS id FROM system.numbers_mt LIMIT 4"],
    ["ClickHouse's system.zeros", "SELECT zero AS id FROM system.zeros LIMIT 4"],
  ])("lets a sql input that only generates rows use %s", (_shape, sql) => {
    expect(lint([], { inputs: [sqlInput(sql)] })).toEqual({ errors: [], warnings: [] });
  });

  it("lints a body with fixture, sql and rows inputs and both formats of equals", () => {
    const inputs = [
      { table: { schema: "raw", name: "customers" }, format: "fixture", fixture_id: "customers" },
      sqlInput("SELECT number AS id FROM numbers(4)"),
      ORDERS_INPUT,
    ];
    const expectations = [
      { type: "equals", name: "by sql", format: "sql", sql: "SELECT 1 AS id, 30 AS total" },
      equals([{ id: 1, total: 30 }]),
    ];
    expect(lint(expectations, { inputs })).toEqual({ errors: [], warnings: [] });
  });
});

describe("lintTest warnings", () => {
  it.each([0.30000000000000004, 0.7999999999])(
    "warns on %s, an expected float printed from arithmetic",
    (value) => {
      expect(lint([equals([{ id: 1, total: value }])])).toEqual({
        warnings: [
          `transform-test:1 equals "output" expects ${value}, a float printed from arithmetic: derive it by hand`,
        ],
        errors: [],
      });
    },
  );

  it("warns on an equals that repeats an input's rows, in any order", () => {
    expect(
      lint([
        equals([
          { id: 2, total: 20 },
          { id: 1, total: 10 },
        ]),
      ]),
    ).toEqual({
      warnings: [
        'transform-test:1 equals "output" repeats an input\'s rows, so it proves only that they pass through',
      ],
      errors: [],
    });
  });

  it("does not warn on derived rows", () => {
    expect(lint([equals([{ id: 1, total: 0.3 }])])).toEqual({ errors: [], warnings: [] });
  });
});
