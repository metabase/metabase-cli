import { describe, expect, it } from "vitest";

import {
  RANGE_PRESETS,
  bucketEnd,
  bucketsIn,
  completeWindow,
  lastCompleteDay,
  lastDayOfBucket,
  resolveRange,
  trendOfQuery,
  trendUnitFor,
} from "../../packages/cli/skill-data/data-app/template/src/kit/periods";

describe("completeWindow", () => {
  it("drops the month the data stops partway through", () => {
    expect(completeWindow({ lastDate: "2026-05-01T10:15:00Z", unit: "month", count: 12 })).toEqual({
      firstBucket: "2025-05-01",
      lastBucket: "2026-04-01",
      lastDay: "2026-04-30",
    });
  });

  it("keeps a month whose last day is the data's last date", () => {
    expect(completeWindow({ lastDate: "2026-03-31", unit: "month", count: 3 })).toEqual({
      firstBucket: "2026-01-01",
      lastBucket: "2026-03-01",
      lastDay: "2026-03-31",
    });
  });

  it("counts the last day as partial when the data stops partway through it", () => {
    expect(completeWindow({ lastDate: "2026-05-01T10:15:00Z", unit: "day", count: 30 })).toEqual({
      firstBucket: "2026-04-01",
      lastBucket: "2026-04-30",
      lastDay: "2026-04-30",
    });
  });

  it("reads the day as written, whatever the offset", () => {
    expect(
      completeWindow({ lastDate: "2026-04-30T23:30:00+09:00", unit: "month", count: 1 }),
    ).toEqual({ firstBucket: "2026-03-01", lastBucket: "2026-03-01", lastDay: "2026-03-31" });
  });

  it("starts weeks on Sunday", () => {
    expect(completeWindow({ lastDate: "2026-05-01T10:15:00Z", unit: "week", count: 4 })).toEqual({
      firstBucket: "2026-03-29",
      lastBucket: "2026-04-19",
      lastDay: "2026-04-25",
    });
  });

  it("drops the quarter the data stops partway through", () => {
    expect(completeWindow({ lastDate: "2026-05-01T10:15:00Z", unit: "quarter", count: 4 })).toEqual(
      { firstBucket: "2025-04-01", lastBucket: "2026-01-01", lastDay: "2026-03-31" },
    );
  });

  it("drops a partial first month when the window reaches the data's first date", () => {
    expect(
      completeWindow({
        lastDate: "2026-05-01T10:15:00Z",
        firstDate: "2024-11-06T08:00:00Z",
        unit: "month",
        count: 36,
      }),
    ).toEqual({ firstBucket: "2024-12-01", lastBucket: "2026-04-01", lastDay: "2026-04-30" });
  });

  it("answers null while the dates load, and when no complete bucket fits between them", () => {
    expect([
      completeWindow({ lastDate: null, unit: "month", count: 12 }),
      completeWindow({ firstDate: null, lastDate: null, unit: "month", count: "all" }),
      completeWindow({
        lastDate: "2026-05-01T10:15:00Z",
        firstDate: "2026-04-10",
        unit: "month",
        count: 12,
      }),
    ]).toEqual([null, null, null]);
  });

  it("refuses a count below one", () => {
    expect(() => completeWindow({ lastDate: "2026-05-01", unit: "month", count: 0 })).toThrow(
      new RangeError("count must be a whole number of buckets, 1 or more: 0"),
    );
  });

  it("refuses a last date that isn't a date", () => {
    expect(() => completeWindow({ lastDate: "May 2026", unit: "month", count: 1 })).toThrow(
      new RangeError("Not a date: May 2026"),
    );
  });
});

describe("completeWindow with every bucket", () => {
  it("reaches back to the first whole bucket the data covers", () => {
    expect(
      completeWindow({
        firstDate: "2024-11-06T09:00:00Z",
        lastDate: "2026-05-01T10:15:00Z",
        unit: "month",
        count: "all",
      }),
    ).toEqual({ firstBucket: "2024-12-01", lastBucket: "2026-04-01", lastDay: "2026-04-30" });
  });

  it("refuses every bucket without the data's first date", () => {
    expect(() => completeWindow({ lastDate: "2026-05-01", unit: "month", count: "all" })).toThrow(
      new RangeError('count "all" needs firstDate, the data\'s first date'),
    );
  });
});

describe("bucketsIn", () => {
  it("lists every bucket's start, oldest first, and nothing while the window is still to be found", () => {
    expect(
      bucketsIn(
        { firstBucket: "2025-11-01", lastBucket: "2026-02-01", lastDay: "2026-02-28" },
        "month",
      ),
    ).toEqual(["2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01"]);
    expect(bucketsIn(null, "month")).toEqual([]);
  });
});

describe("bucketEnd", () => {
  it("gives a bucket's last day", () => {
    expect([
      bucketEnd("2024-02-01", "month"),
      bucketEnd("2026-04-01", "quarter"),
      bucketEnd("2026-04-05", "week"),
    ]).toEqual(["2024-02-29", "2026-06-30", "2026-04-11"]);
  });
});

// Orders from early December 2024 to six hours into May 2026.
const DATA = {
  presets: RANGE_PRESETS,
  firstDate: "2024-12-01T08:12:00+07:00",
  lastDate: "2026-05-01T05:59:51+07:00",
};

describe("lastDayOfBucket", () => {
  it("gives the last day of the bucket a day falls in", () => {
    expect([
      lastDayOfBucket("2026-04-30", "week"),
      lastDayOfBucket("2026-04-25", "week"),
      lastDayOfBucket("2026-02-10T08:00:00+07:00", "month"),
      lastDayOfBucket("2026-04-30", "day"),
      lastDayOfBucket("not a date", "week"),
    ]).toEqual(["2026-05-02", "2026-04-25", "2026-02-28", "2026-04-30", null]);
  });
});

// A query of one stage, its breakouts and filters as given.
function stage(breakout: unknown[], filters: unknown[]): unknown {
  return { "lib/type": "mbql/query", stages: [{ breakout, filters }] };
}

describe("trendOfQuery", () => {
  const orderedAt = ["field", { "base-type": "type/DateTimeWithLocalTZ" }, 75];
  const byWeek = ["field", { "lib/uuid": "b1", "temporal-unit": "week" }, 75];
  const status = ["field", { "base-type": "type/Text" }, 76];

  it("reads a trend's unit and the end of the between filter on its column", () => {
    expect(
      trendOfQuery(
        stage(
          [byWeek],
          [
            ["=", {}, status, "completed"],
            ["between", {}, orderedAt, "2026-02-01", "2026-04-30"],
          ],
        ),
      ),
    ).toEqual({ unit: "week", end: "2026-04-30" });
  });

  it("reads a saved question's path references alike", () => {
    const path = ["Boba", "public", "orders", "ordered_at"];
    const query = stage(
      [["field", { "temporal-unit": "month" }, path]],
      [["between", {}, ["field", {}, path], "2026-01-01", "2026-03-31"]],
    );
    expect(trendOfQuery(query)).toEqual({ unit: "month", end: "2026-03-31" });
  });

  it("reads the between filter the SDK adds in a later stage, on the column's result name", () => {
    const query = {
      "lib/type": "mbql/query",
      stages: [
        { breakout: [byWeek], filters: [] },
        {
          filters: [
            [
              "between",
              {},
              ["field", { "base-type": "type/DateTime" }, "ORDERED_AT"],
              "2026-02-01",
              "2026-04-30",
            ],
          ],
        },
      ],
    };
    expect(trendOfQuery(query)).toEqual({ unit: "week", end: "2026-04-30" });
  });

  it("has no end when no between filter bounds the trend's column", () => {
    const query = stage([byWeek], [["between", {}, ["field", {}, 80], "2026-02-01", "2026-04-30"]]);
    expect(trendOfQuery(query)).toEqual({ unit: "week", end: null });
  });

  it("is null for a question with no temporal breakout, and for another shape", () => {
    expect([
      trendOfQuery(stage([status], [])),
      trendOfQuery({ type: "native", native: { query: "select 1" } }),
      trendOfQuery(null),
    ]).toEqual([null, null, null]);
  });
});

describe("lastCompleteDay", () => {
  it("ends the day before a last date that stops partway through its day", () => {
    expect([lastCompleteDay(DATA.lastDate), lastCompleteDay("2026-04-30")]).toEqual([
      "2026-04-30",
      "2026-04-30",
    ]);
  });
});

describe("resolveRange", () => {
  it("counts a month preset back from the last whole month, against the three before, by week", () => {
    expect(resolveRange({ kind: "preset", key: "3m" }, DATA)).toEqual({
      start: "2026-02-01",
      end: "2026-04-30",
      previous: { start: "2025-11-01", end: "2026-01-31" },
      trendUnit: "week",
      trend: { firstBucket: "2026-02-01", lastBucket: "2026-04-19", lastDay: "2026-04-25" },
    });
  });

  it("shows 30 whole days by day, against the 30 before", () => {
    expect(resolveRange({ kind: "preset", key: "30d" }, DATA)).toEqual({
      start: "2026-04-01",
      end: "2026-04-30",
      previous: { start: "2026-03-02", end: "2026-03-31" },
      trendUnit: "day",
      trend: { firstBucket: "2026-04-01", lastBucket: "2026-04-30", lastDay: "2026-04-30" },
    });
  });

  it("covers every whole day for All time, by month, with nothing to compare with", () => {
    expect(resolveRange({ kind: "all" }, DATA)).toEqual({
      start: "2024-12-02",
      end: "2026-04-30",
      previous: null,
      trendUnit: "month",
      trend: { firstBucket: "2025-01-01", lastBucket: "2026-04-01", lastDay: "2026-04-30" },
    });
  });

  it("stops a custom range at the last whole day, and compares a range the data can't reach back from with nothing", () => {
    expect([
      resolveRange({ kind: "custom", start: "2026-04-20", end: "2026-05-01" }, DATA),
      resolveRange({ kind: "custom", start: "2024-12-10", end: "2025-02-10" }, DATA),
    ]).toEqual([
      {
        start: "2026-04-20",
        end: "2026-04-30",
        previous: { start: "2026-04-09", end: "2026-04-19" },
        trendUnit: "day",
        trend: { firstBucket: "2026-04-20", lastBucket: "2026-04-30", lastDay: "2026-04-30" },
      },
      {
        start: "2024-12-10",
        end: "2025-02-10",
        previous: null,
        trendUnit: "week",
        trend: { firstBucket: "2024-12-15", lastBucket: "2025-02-02", lastDay: "2025-02-08" },
      },
    ]);
  });

  it("starts a custom range's trend at the data's first whole bucket when the range starts before the data", () => {
    const shown = resolveRange({ kind: "custom", start: "2024-10-01", end: "2025-06-30" }, DATA);
    expect(shown === null ? null : shown.trend).toEqual({
      firstBucket: "2025-01-01",
      lastBucket: "2025-06-01",
      lastDay: "2025-06-30",
    });
  });

  it("waits for the data's dates", () => {
    expect(resolveRange({ kind: "all" }, { ...DATA, lastDate: null })).toBeNull();
  });
});

describe("trendUnitFor", () => {
  it("follows the range's length: a month by day, three months by week, a year by month", () => {
    expect([30, 92, 365, 1500].map(trendUnitFor)).toEqual(["day", "week", "month", "quarter"]);
  });
});
