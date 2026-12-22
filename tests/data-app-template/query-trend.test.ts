import { describe, expect, it } from "vitest";

import { trendOfQuery } from "../../packages/cli/skill-data/data-app/template/src/kit/query-trend";

function query(...stages: unknown[]): unknown {
  return { "lib/type": "mbql/query", stages };
}

function between(column: unknown, end = "2026-04-30"): unknown[] {
  return ["between", {}, column, "2026-02-01", end];
}

describe("trendOfQuery", () => {
  const orderedAt = ["field", { "base-type": "type/DateTimeWithLocalTZ" }, 75];
  const byWeek = ["field", { "lib/uuid": "b1", "temporal-unit": "week" }, 75];
  const status = ["field", { "base-type": "type/Text" }, 76];
  const byMonth = ["field", { "lib/uuid": "b2", "temporal-unit": "month" }, 75];
  const orderedAtName = ["field", { "base-type": "type/DateTime" }, "ORDERED_AT"];

  it("reads a trend's unit and the end of the between filter on its column, and no end from one on another column's id", () => {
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
    const later = { filters: [between(orderedAtName)] };
    expect(trendOfQuery(query({ breakout: [byWeek], filters: [] }, later))).toEqual({
      unit: "week",
      end: "2026-05-02",
    });
  });

  it("reads a later-stage between on the bucketed column through the end of its last bucket", () => {
    const toMonth = (end: string) =>
      trendOfQuery(
        query({ breakout: [byMonth], filters: [] }, { filters: [between(orderedAtName, end)] }),
      );
    expect([toMonth("2026-04-30"), toMonth("2026-04-01")]).toEqual([
      { unit: "month", end: "2026-04-30" },
      { unit: "month", end: "2026-04-30" },
    ]);
  });

  it("reads a temporal breakout the SDK adds in a later stage, with the between filter beside it", () => {
    const createdAt = ["field", { "base-type": "type/DateTime" }, "CREATED_AT"];
    const byMonthNamed = ["field", { "temporal-unit": "month" }, "CREATED_AT"];
    const filters = [between(createdAt, "2026-04-15")];
    expect([
      trendOfQuery(query({ breakout: [byMonthNamed], filters })),
      trendOfQuery(query({ filters: [] }, { breakout: [byMonthNamed], filters })),
    ]).toEqual([
      { unit: "month", end: "2026-04-15" },
      { unit: "month", end: "2026-04-15" },
    ]);
  });

  it("reads no end from a between on another column named by a string", () => {
    const byMonthNamed = ["field", { "temporal-unit": "month" }, "CREATED_AT"];
    const shippedAt = ["field", { "base-type": "type/DateTime" }, "SHIPPED_AT"];
    expect(
      trendOfQuery(query({ breakout: [byMonthNamed], filters: [between(shippedAt)] })),
    ).toEqual({ unit: "month", end: null });
  });

  it("reads no end from a between on a column that holds no dates, beside a breakout named by id", () => {
    const statusName = ["field", { "base-type": "type/Text" }, "STATUS"];
    expect(
      trendOfQuery(query({ breakout: [byWeek], filters: [between(statusName, "M")] })),
    ).toEqual({ unit: "week", end: null });
  });

  it("takes the earliest stage's end where a between in each stage bounds the trend", () => {
    const later = { filters: [between(orderedAtName, "2026-03-31")] };
    expect(
      trendOfQuery(
        query({ breakout: [byWeek], filters: [between(orderedAt, "2026-04-15")] }, later),
      ),
    ).toEqual({ unit: "week", end: "2026-04-15" });
  });

  it("is null for a question with no temporal breakout, and for another shape", () => {
    expect([
      trendOfQuery(query({ breakout: [status], filters: [] })),
      trendOfQuery({ type: "native", native: { query: "select 1" } }),
      trendOfQuery(null),
    ]).toEqual([null, null, null]);
  });
});
