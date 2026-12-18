import { describe, expect, it } from "vitest";

import { trendOfQuery } from "../../packages/cli/skill-data/data-app/template/src/kit/query-trend";

function query(...stages: unknown[]): unknown {
  return { "lib/type": "mbql/query", stages };
}

function between(column: unknown): unknown[] {
  return ["between", {}, column, "2026-02-01", "2026-04-30"];
}

describe("trendOfQuery", () => {
  const orderedAt = ["field", { "base-type": "type/DateTimeWithLocalTZ" }, 75];
  const byWeek = ["field", { "lib/uuid": "b1", "temporal-unit": "week" }, 75];
  const status = ["field", { "base-type": "type/Text" }, 76];

  it("reads a trend's unit and the end of the between filter on its column, none on another", () => {
    expect([
      trendOfQuery(
        query({ breakout: [byWeek], filters: [["=", {}, status, "x"], between(orderedAt)] }),
      ),
      trendOfQuery(query({ breakout: [byWeek], filters: [between(["field", {}, 80])] })),
    ]).toEqual([
      { unit: "week", end: "2026-04-30" },
      { unit: "week", end: null },
    ]);
  });

  it("reads the between filter the SDK adds in a later stage, on the column's result name", () => {
    const later = { filters: [between(["field", { "base-type": "type/DateTime" }, "ORDERED_AT"])] };
    expect(trendOfQuery(query({ breakout: [byWeek], filters: [] }, later))).toEqual({
      unit: "week",
      end: "2026-04-30",
    });
  });

  it("is null for a question with no temporal breakout, and for another shape", () => {
    expect([
      trendOfQuery(query({ breakout: [status], filters: [] })),
      trendOfQuery({ type: "native", native: { query: "select 1" } }),
      trendOfQuery(null),
    ]).toEqual([null, null, null]);
  });
});
