import * as fc from "fast-check";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  RANGE_PRESETS,
  bucketEnd,
  bucketsIn,
  type DateValue,
  completeWindow,
  lastCompleteDay,
  lastDayOfBucket,
  resolveRange,
  trendUnitFor,
} from "../../packages/cli/skill-data/data-app/template/src/kit/periods";

describe("DateValue", () => {
  it("takes a date only as the string the data writes, never as a Date", () => {
    expectTypeOf<Date>().not.toMatchTypeOf<DateValue>();
  });
});

describe("completeWindow", () => {
  it("drops the bucket the data stops partway through, by month, day or quarter", () => {
    const lastDate = "2026-05-01T10:15:00Z";
    expect([
      completeWindow({ lastDate, unit: "month", count: 12 }),
      completeWindow({ lastDate, unit: "day", count: 30 }),
      completeWindow({ lastDate, unit: "quarter", count: 4 }),
    ]).toEqual([
      { firstBucket: "2025-05-01", lastBucket: "2026-04-01", lastDay: "2026-04-30" },
      { firstBucket: "2026-04-01", lastBucket: "2026-04-30", lastDay: "2026-04-30" },
      { firstBucket: "2025-04-01", lastBucket: "2026-01-01", lastDay: "2026-03-31" },
    ]);
  });

  it("drops the month the data stops seconds, or a fraction of a second, into", () => {
    expect([
      completeWindow({ lastDate: "2026-04-30T00:00:30Z", unit: "month", count: 1 }),
      completeWindow({ lastDate: "2026-04-30T00:00:00.500Z", unit: "month", count: 1 }),
      completeWindow({ lastDate: "2026-04-30T00:00:00.000Z", unit: "month", count: 1 }),
    ]).toEqual([
      { firstBucket: "2026-03-01", lastBucket: "2026-03-01", lastDay: "2026-03-31" },
      { firstBucket: "2026-03-01", lastBucket: "2026-03-01", lastDay: "2026-03-31" },
      { firstBucket: "2026-04-01", lastBucket: "2026-04-01", lastDay: "2026-04-30" },
    ]);
  });

  it("drops the day the data stops partway through when a space stands before the time", () => {
    expect([
      completeWindow({ lastDate: "2026-05-01T05:59:51", unit: "day", count: 1 }),
      completeWindow({ lastDate: "2026-05-01 05:59:51", unit: "day", count: 1 }),
    ]).toEqual([
      { firstBucket: "2026-04-30", lastBucket: "2026-04-30", lastDay: "2026-04-30" },
      { firstBucket: "2026-04-30", lastBucket: "2026-04-30", lastDay: "2026-04-30" },
    ]);
  });

  it("keeps a year before 0100 as written", () => {
    expect([
      completeWindow({ lastDate: "0150-03-31", unit: "month", count: 1 }),
      completeWindow({ lastDate: "0050-03-31", unit: "month", count: 1 }),
    ]).toEqual([
      { firstBucket: "0150-03-01", lastBucket: "0150-03-01", lastDay: "0150-03-31" },
      { firstBucket: "0050-03-01", lastBucket: "0050-03-01", lastDay: "0050-03-31" },
    ]);
  });

  it("keeps a month whose last day is the data's last date", () => {
    expect(completeWindow({ lastDate: "2026-03-31", unit: "month", count: 3 })).toEqual({
      firstBucket: "2026-01-01",
      lastBucket: "2026-03-01",
      lastDay: "2026-03-31",
    });
  });

  it("reads the day as written, whatever the offset", () => {
    expect(
      completeWindow({ lastDate: "2026-04-30T23:30:00-07:00", unit: "month", count: 1 }),
    ).toEqual({ firstBucket: "2026-03-01", lastBucket: "2026-03-01", lastDay: "2026-03-31" });
  });

  it("starts weeks on Sunday", () => {
    expect(completeWindow({ lastDate: "2026-05-01T10:15:00Z", unit: "week", count: 4 })).toEqual({
      firstBucket: "2026-03-29",
      lastBucket: "2026-04-19",
      lastDay: "2026-04-25",
    });
  });

  it("starts at the first whole bucket, for a count that reaches past the data's first date and for every bucket", () => {
    const dates = { lastDate: "2026-05-01T10:15:00Z", firstDate: "2024-11-06T08:00:00Z" };
    const window = { firstBucket: "2024-12-01", lastBucket: "2026-04-01", lastDay: "2026-04-30" };
    expect([
      completeWindow({ ...dates, unit: "month", count: 36 }),
      completeWindow({ ...dates, unit: "month", count: "all" }),
    ]).toEqual([window, window]);
  });

  it("answers null while the dates load, and when no complete bucket fits between them", () => {
    expect([
      completeWindow({ lastDate: null, unit: "month", count: 12 }),
      completeWindow({
        firstDate: null,
        lastDate: "2026-05-01T10:15:00Z",
        unit: "month",
        count: "all",
      }),
      completeWindow({
        lastDate: "2026-05-01T10:15:00Z",
        firstDate: "2026-04-10",
        unit: "month",
        count: 12,
      }),
    ]).toEqual([null, null, null]);
  });

  it.each([
    [{ lastDate: "2026-05-01", count: 0 }, "count must be a whole number of buckets, 1 or more: 0"],
    [{ lastDate: "May 2026", count: 1 }, "Not a date: May 2026"],
    [{ lastDate: "2026-02-30", count: 1 }, "Not a date: 2026-02-30"],
    [
      { lastDate: "2026-05-01", count: "all" as const },
      'count "all" needs firstDate, the data\'s first date',
    ],
  ])("refuses %j", (options, message) => {
    const refused = () => completeWindow({ ...options, unit: "month" });
    expect(refused).toThrow(RangeError);
    expect(refused).toThrow(message);
  });
});

const MONTHS_PER_YEAR = 12;
const UNIT_MONTHS = { month: 1, quarter: 3 } as const;

function daysInMonth(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month - 1];
}

function dayString(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

// The window by plain calendar arithmetic, months counted as year * 12 + month, with no Date.
function referenceWindow(
  last: CalendarDay,
  partial: boolean,
  unit: keyof typeof UNIT_MONTHS,
  count: number,
) {
  const size = UNIT_MONTHS[unit];
  const lastMonth = last.year * MONTHS_PER_YEAR + last.month - 1;
  const steppedBack = partial && last.day === 1;
  const wholeMonth = steppedBack ? lastMonth - 1 : lastMonth;
  const wholeYear = Math.floor(wholeMonth / MONTHS_PER_YEAR);
  const wholeDay = steppedBack
    ? daysInMonth(wholeYear, (wholeMonth % MONTHS_PER_YEAR) + 1)
    : last.day - (partial ? 1 : 0);
  const containing = Math.floor(wholeMonth / size) * size;
  const endsBucket =
    wholeMonth === containing + size - 1 &&
    wholeDay === daysInMonth(wholeYear, (wholeMonth % MONTHS_PER_YEAR) + 1);
  const lastBucket = endsBucket ? containing : containing - size;
  const start = (month: number) =>
    dayString(Math.floor(month / MONTHS_PER_YEAR), (month % MONTHS_PER_YEAR) + 1, 1);
  const lastMonthOfBucket = lastBucket + size - 1;
  const endYear = Math.floor(lastMonthOfBucket / MONTHS_PER_YEAR);
  const endMonth = (lastMonthOfBucket % MONTHS_PER_YEAR) + 1;
  return {
    firstBucket: start(lastBucket - (count - 1) * size),
    lastBucket: start(lastBucket),
    lastDay: dayString(endYear, endMonth, daysInMonth(endYear, endMonth)),
  };
}

const calendarDays = fc
  .record({
    year: fc.integer({ min: 1100, max: 9000 }),
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 31 }),
  })
  .map(({ year, month, day }) => ({ year, month, day: Math.min(day, daysInMonth(year, month)) }));

describe("completeWindow, swept", () => {
  it("agrees with plain calendar arithmetic by month and quarter, for any last date, whole or partial", () => {
    fc.assert(
      fc.property(
        calendarDays,
        fc.boolean(),
        fc.constantFrom("month", "quarter"),
        fc.integer({ min: 1, max: 24 }),
        (last, partial, unit, count) => {
          const day = dayString(last.year, last.month, last.day);
          const lastDate = partial ? `${day}T05:30:00` : day;
          expect(completeWindow({ lastDate, unit, count })).toEqual(
            referenceWindow(last, partial, unit, count),
          );
        },
      ),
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

describe("lastDayOfBucket", () => {
  it("gives the last day of the bucket a day falls in", () => {
    expect([
      lastDayOfBucket("2026-04-30", "week"),
      lastDayOfBucket("2026-04-25", "week"),
      lastDayOfBucket("2026-02-10T08:00:00+07:00", "month"),
      lastDayOfBucket("2026-05-15", "quarter"),
      lastDayOfBucket("2026-04-30", "day"),
      lastDayOfBucket("not a date", "week"),
    ]).toEqual(["2026-05-02", "2026-04-25", "2026-02-28", "2026-06-30", "2026-04-30", null]);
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

  it("starts a custom range's trend at the data's first whole bucket when the range starts before the data", () => {
    expect(resolveRange({ kind: "custom", start: "2024-10-01", end: "2025-06-30" }, DATA)).toEqual({
      start: "2024-10-01",
      end: "2025-06-30",
      previous: null,
      trendUnit: "month",
      trend: { firstBucket: "2025-01-01", lastBucket: "2025-06-01", lastDay: "2025-06-30" },
    });
  });

  it("counts a custom range's trend unit from the days the data covers, when the range starts long before it", () => {
    const short = { presets: RANGE_PRESETS, firstDate: "2026-03-01", lastDate: "2026-04-30" };
    expect(resolveRange({ kind: "custom", start: "2020-01-01", end: "2026-04-30" }, short)).toEqual(
      {
        start: "2020-01-01",
        end: "2026-04-30",
        previous: null,
        trendUnit: "week",
        trend: { firstBucket: "2026-03-01", lastBucket: "2026-04-19", lastDay: "2026-04-25" },
      },
    );
  });

  it("answers null for a custom range that starts after the data's last whole day", () => {
    expect(
      resolveRange({ kind: "custom", start: "2026-05-01", end: "2026-05-03" }, DATA),
    ).toBeNull();
  });

  it("waits for the data's dates", () => {
    expect(resolveRange({ kind: "all" }, { ...DATA, lastDate: null })).toBeNull();
  });
});

describe("trendUnitFor", () => {
  it("follows the range's length: a month by day, three months by week, a year by month", () => {
    expect([30, 92, 365, 1500].map(trendUnitFor)).toEqual(["day", "week", "month", "quarter"]);
  });

  it("keeps each unit through its longest range, and moves on a day past it", () => {
    expect([31, 32, 183, 184, 1096, 1097].map(trendUnitFor)).toEqual([
      "day",
      "week",
      "week",
      "month",
      "month",
      "quarter",
    ]);
  });
});
