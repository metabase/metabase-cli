import { describe, expect, it } from "vitest";

import { casesOf, depthProblems } from "./depth.mjs";

function rows(count) {
  return Array.from({ length: count }, (_, i) => ({ id: i }));
}

function rowsInput(count) {
  return { table: { schema: "s", name: "t" }, format: "rows", columns: [], rows: rows(count) };
}

function equals(count) {
  return { type: "equals", name: "output", format: "rows", columns: [], rows: rows(count) };
}

const EMPTY = { type: "empty", name: "key is unique", sql: "SELECT 1" };
const TRANSFORM = { kind: "transform" };

describe("casesOf", () => {
  it("takes the larger of the biggest rows input and the biggest rows equals", () => {
    expect(
      casesOf({ inputs: [rowsInput(1), rowsInput(3)], expectations: [equals(5), EMPTY] }),
    ).toBe(5);
  });

  it("counts a sql input and a sql equals as nothing, since their size is unknown before a run", () => {
    const sqlInput = { table: { schema: "s", name: "t" }, format: "sql", sql: "SELECT 1" };
    const sqlEquals = { type: "equals", name: "output", format: "sql", sql: "SELECT 1" };
    expect(casesOf({ inputs: [sqlInput], expectations: [sqlEquals] })).toBe(0);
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
    const small = { inputs: [rowsInput(2)], expectations: [equals(1), EMPTY] };
    expect(depthProblems(TRANSFORM, [small, small])).toEqual([]);
  });

  it("asks no cast of an entity whose tests read no table", () => {
    expect(depthProblems(TRANSFORM, [{ inputs: [], expectations: [equals(1), EMPTY] }])).toEqual(
      [],
    );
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
