import { describe, expect, it } from "vitest";

import { casesOf, depthProblems } from "./depth.mjs";

function rows(count, firstId = 0) {
  return Array.from({ length: count }, (_, i) => ({ id: firstId + i }));
}

const ID_COLUMN = [{ name: "id", cast_type: "Int32" }];

function rowsInput(count, firstId = 0) {
  return {
    table: { schema: "s", name: "t" },
    format: "rows",
    columns: ID_COLUMN,
    rows: rows(count, firstId),
  };
}

function equals(count) {
  return { type: "equals", name: "output", format: "rows", columns: ID_COLUMN, rows: rows(count) };
}

function reversedKeys(object) {
  return Object.fromEntries(Object.entries(object).toReversed());
}

function casesShort(count) {
  return `${count} case(s), needs 4: cast a row on each side of a filter, one on its boundary and one with NULL`;
}

const EMPTY = { type: "empty", name: "key is unique", sql: "SELECT 1" };
const TRANSFORM = { kind: "transform" };
const FIXTURE_INPUT = { table: { schema: "s", name: "u" }, format: "fixture", fixture_id: "3" };
const SQL_INPUT = { table: { schema: "s", name: "t" }, format: "sql", sql: "SELECT 1" };

describe("casesOf", () => {
  it("takes the larger of the biggest rows input and the biggest rows equals", () => {
    expect(
      casesOf({ inputs: [rowsInput(1), rowsInput(3)], expectations: [equals(5), EMPTY] }),
    ).toBe(5);
  });

  it("counts a fixture input by the rows the gate gave it from its fixture file", () => {
    const withRows = { ...FIXTURE_INPUT, rows: rows(4) };
    expect(casesOf({ inputs: [withRows], expectations: [equals(1), EMPTY] })).toBe(4);
  });

  it("counts sql inputs, fixture inputs without their rows and a sql equals as nothing, since their size is unknown before a run", () => {
    const sqlEquals = { type: "equals", name: "output", format: "sql", sql: "SELECT 1" };
    expect(casesOf({ inputs: [SQL_INPUT, FIXTURE_INPUT], expectations: [sqlEquals] })).toBe(0);
  });

  it("counts four copies of one row as one case", () => {
    const copies = { ...rowsInput(1), rows: [{ id: 0 }, { id: 0 }, { id: 0 }, { id: 0 }] };
    expect(casesOf({ inputs: [copies], expectations: [equals(1)] })).toBe(1);
  });
});

describe("depthProblems", () => {
  it("passes a transform with a pinned output, an invariant and a cast of four rows", () => {
    expect(
      depthProblems(TRANSFORM, [{ inputs: [rowsInput(4)], expectations: [equals(2), EMPTY] }]),
    ).toEqual([]);
  });

  it("reports an entity with no test", () => {
    expect(depthProblems(TRANSFORM, [])).toEqual(["no test"]);
  });

  it("fails a one-row token test on its missing invariant and its single case", () => {
    expect(
      depthProblems(TRANSFORM, [{ inputs: [rowsInput(1)], expectations: [equals(1)] }]),
    ).toEqual([
      "no empty expectation: state an invariant the output must hold",
      "1 case(s), needs 4: cast a row on each side of a filter, one on its boundary and one with NULL",
    ]);
  });

  it("fails a test of empty expectations only, which passes on an empty output", () => {
    expect(depthProblems(TRANSFORM, [{ inputs: [rowsInput(4)], expectations: [EMPTY] }])).toEqual([
      "no equals expectation: pin the output with hand-derived rows, since an empty-only test passes on an empty output",
    ]);
  });

  it("adds up the cases of every test of the entity", () => {
    const first = { inputs: [rowsInput(2)], expectations: [equals(1), EMPTY] };
    const second = { inputs: [rowsInput(2, 2)], expectations: [equals(1), EMPTY] };
    expect(depthProblems(TRANSFORM, [first, second])).toEqual([]);
  });

  it("asks no cast of an entity whose tests read no table", () => {
    expect(depthProblems(TRANSFORM, [{ inputs: [], expectations: [equals(1), EMPTY] }])).toEqual(
      [],
    );
  });

  it.each(["question", "model", "metric"])("asks a %s for an invariant", (kind) => {
    expect(
      depthProblems({ kind }, [{ inputs: [rowsInput(4)], expectations: [equals(2)] }]),
    ).toEqual(["no empty expectation: state an invariant the output must hold"]);
  });

  it("counts a test saved twice once", () => {
    const test = { inputs: [rowsInput(4)], expectations: [equals(1)] };
    expect(depthProblems({ kind: "measure" }, [test, structuredClone(test)])).toEqual([
      "1 test(s), needs 2: one value hides offsetting errors, so give the zero case a test of its own",
    ]);
  });

  it("counts the cases of two identical tests once", () => {
    const test = { inputs: [rowsInput(2)], expectations: [equals(1), EMPTY] };
    expect(depthProblems({ kind: "question" }, [test, structuredClone(test)])).toEqual([
      casesShort(2),
    ]);
  });

  it("counts two tests that differ only in the order of their keys once", () => {
    const test = { inputs: [rowsInput(2)], expectations: [equals(1), EMPTY] };
    const reordered = {
      inputs: test.inputs.map(reversedKeys),
      expectations: test.expectations.map(reversedKeys),
    };
    expect(depthProblems({ kind: "question" }, [reordered])).toEqual([casesShort(2)]);
    expect(depthProblems({ kind: "question" }, [test, reordered])).toEqual([casesShort(2)]);
  });

  it("counts two action tests that differ only in their parameters as two tests", () => {
    const test = {
      inputs: [rowsInput(2)],
      expectations: [EMPTY, { ...EMPTY, name: "row count is unchanged" }],
    };
    const tests = [
      { ...test, parameters: { order_id: 0 } },
      { ...test, parameters: { order_id: 1 } },
    ];
    expect(depthProblems({ kind: "action" }, tests)).toEqual([]);
  });

  it("counts two card tests that differ only in their now as two tests", () => {
    const test = { inputs: [rowsInput(2)], expectations: [equals(1), EMPTY] };
    const tests = [
      { ...test, now: "2026-01-01T00:00:00Z" },
      { ...test, now: "2026-07-01T00:00:00Z" },
    ];
    expect(depthProblems({ kind: "question" }, tests)).toEqual([]);
  });

  it("counts two tests that share a cast and pin different outputs as two tests", () => {
    const tests = [
      { inputs: [rowsInput(4)], expectations: [equals(2)] },
      { inputs: [rowsInput(4)], expectations: [equals(0)] },
    ];
    expect(depthProblems({ kind: "measure" }, tests)).toEqual([]);
  });

  it("counts rows that differ only in key order as one case", () => {
    const input = {
      table: { schema: "s", name: "t" },
      format: "rows",
      columns: [
        { name: "a", cast_type: "Int32" },
        { name: "b", cast_type: "Int32" },
      ],
      rows: [
        { a: 1, b: 2 },
        { b: 2, a: 1 },
      ],
    };
    expect(
      depthProblems({ kind: "segment" }, [{ inputs: [input], expectations: [equals(1)] }]),
    ).toEqual([casesShort(1)]);
  });

  it.each([
    ["a saved fixture", FIXTURE_INPUT],
    ["a sql input", SQL_INPUT],
  ])("asks for cases from a test whose only input is %s", (_shape, input) => {
    expect(
      depthProblems({ kind: "question" }, [{ inputs: [input], expectations: [equals(1), EMPTY] }]),
    ).toEqual([casesShort(1)]);
  });

  it("asks for cases when one test reads a table and another reads none", () => {
    const tests = [
      { inputs: [rowsInput(1)], expectations: [equals(1), EMPTY] },
      { inputs: [], expectations: [equals(1), EMPTY] },
    ];
    expect(depthProblems({ kind: "question" }, tests)).toEqual([casesShort(2)]);
  });

  it("asks no invariant of a segment", () => {
    expect(
      depthProblems({ kind: "segment" }, [{ inputs: [rowsInput(5)], expectations: [equals(2)] }]),
    ).toEqual([]);
  });

  it("asks a measure for a second test", () => {
    expect(
      depthProblems({ kind: "measure" }, [{ inputs: [rowsInput(4)], expectations: [equals(1)] }]),
    ).toEqual([
      "1 test(s), needs 2: one value hides offsetting errors, so give the zero case a test of its own",
    ]);
  });

  it("asks an action for two empty expectations instead of an equals", () => {
    expect(
      depthProblems({ kind: "action" }, [{ inputs: [rowsInput(4)], expectations: [EMPTY] }]),
    ).toEqual([
      "1 empty expectation(s), needs 2: one for rows left with the wrong values, one for the wrong number of rows",
    ]);
  });
});
