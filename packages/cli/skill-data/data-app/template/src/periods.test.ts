import { describe, expect, it } from "vitest";

import { completeWindow } from "./periods";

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
