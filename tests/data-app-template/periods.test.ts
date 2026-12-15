import { describe, expect, it } from "vitest";

import {
  RANGE_PRESETS,
  bucketEnd,
  bucketsIn,
  completeWindow,
  lastCompleteDay,
  resolveRange,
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

  it("answers null while the last date is missing", () => {
    expect(completeWindow({ lastDate: null, unit: "month", count: 12 })).toBeNull();
  });

  it("answers null when no complete bucket fits between the first and last dates", () => {
    expect(
      completeWindow({
        lastDate: "2026-05-01T10:15:00Z",
        firstDate: "2026-04-10",
        unit: "month",
        count: 12,
      }),
    ).toBeNull();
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

  it("has no window of every bucket while the data's first date loads", () => {
    expect(
      completeWindow({ firstDate: null, lastDate: null, unit: "month", count: "all" }),
    ).toBeNull();
  });

  it("refuses every bucket without the data's first date", () => {
    expect(() => completeWindow({ lastDate: "2026-05-01", unit: "month", count: "all" })).toThrow(
      'count "all" needs firstDate',
    );
  });
});

describe("bucketsIn", () => {
  it("lists every bucket's start, oldest first", () => {
    expect(
      bucketsIn(
        { firstBucket: "2025-11-01", lastBucket: "2026-02-01", lastDay: "2026-02-28" },
        "month",
      ),
    ).toEqual(["2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01"]);
  });

  it("lists nothing while the window is still to be found", () => {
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

  it("waits for the data's dates", () => {
    expect(resolveRange({ kind: "all" }, { ...DATA, lastDate: null })).toBeNull();
  });
});

describe("trendUnitFor", () => {
  it("follows the range's length: a month by day, three months by week, a year by month", () => {
    expect([30, 92, 365, 1500].map(trendUnitFor)).toEqual(["day", "week", "month", "quarter"]);
  });
});
