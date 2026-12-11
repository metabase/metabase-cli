import { describe, expect, it } from "vitest";

import {
  displayName,
  errorMessage,
  formatBucket,
  formatCompact,
  formatDay,
  formatHour,
  formatMoney,
  formatMonth,
  formatNumber,
  formatPercent,
  formatSigned,
  formatSpan,
  formatWindow,
  humanize,
  summarySentence,
} from "./format";

describe("number formatters", () => {
  it("format a value", () => {
    expect([
      formatNumber(14012),
      formatNumber(4.256, 1),
      formatMoney(1234.5),
      formatPercent(0.125),
      formatCompact(14012),
    ]).toEqual(["14,012", "4.3", "$1,234.50", "12.5%", "14K"]);
  });

  it("show a missing or non-finite value as a dash, and 0 as a value", () => {
    expect([
      formatNumber(null),
      formatMoney(undefined),
      formatPercent(Number.NaN),
      formatCompact(Number.POSITIVE_INFINITY),
      formatNumber(0),
    ]).toEqual(["–", "–", "–", "–", "0"]);
  });
});

describe("date formatters", () => {
  it("format the day a value is written with", () => {
    expect([formatDay("2026-05-01T23:30:00-07:00"), formatMonth("2026-04-01")]).toEqual([
      "May 1, 2026",
      "Apr 2026",
    ]);
  });

  it("show a missing or unreadable date as a dash", () => {
    expect([formatDay(null), formatMonth("last month")]).toEqual(["–", "–"]);
  });
});

describe("formatWindow", () => {
  it("writes the days a complete window covers", () => {
    expect([
      formatWindow({ firstBucket: "2025-01-01", lastBucket: "2025-12-01", lastDay: "2025-12-31" }),
      formatWindow({ firstBucket: "2024-10-01", lastBucket: "2025-09-01", lastDay: "2025-09-30" }),
    ]).toEqual(["Jan 1 – Dec 31, 2025", "Oct 1, 2024 – Sep 30, 2025"]);
  });

  it("shows a window still to be found as a dash", () => {
    expect(formatWindow(null)).toBe("–");
  });
});

it("writes an hour of the day on a 12-hour clock", () => {
  expect([0, 9, 12, 15, 23, 24].map(formatHour)).toEqual([
    "12 am",
    "9 am",
    "12 pm",
    "3 pm",
    "11 pm",
    "–",
  ]);
});

it("humanizes column names", () => {
  expect(["net_amount", "NET_AMOUNT", "netAmount", "store_id", "count"].map(humanize)).toEqual([
    "Net amount",
    "Net amount",
    "Net amount",
    "Store ID",
    "Count",
  ]);
});

it("reads a hook's error as the server's message", () => {
  expect([
    errorMessage({ status: 400, data: "Unknown column" }),
    errorMessage({ status: 500, data: { message: "Query timed out" } }),
    errorMessage(new Error("Network error")),
  ]).toEqual(["Unknown column", "Query timed out", "Network error"]);
});

describe("formatSigned", () => {
  it("signs a change and formats its size", () => {
    expect([
      formatSigned(4),
      formatSigned(-46.9, formatMoney),
      formatSigned(0.04, formatPercent),
    ]).toEqual(["+4", "\u2212$46.90", "+4%"]);
  });

  it("writes no sign for no change, and a dash for a missing one", () => {
    expect([formatSigned(0, formatMoney), formatSigned(null)]).toEqual(["$0.00", "–"]);
  });
});

describe("displayName", () => {
  it("prefers the name field", () => {
    expect(displayName("  Downtown ", { noun: "Store", id: 154 })).toBe("Downtown");
  });

  it("falls back to the noun and id only when the name is empty", () => {
    expect([
      displayName(null, { noun: "Store", id: 154 }),
      displayName("", { noun: "Store", id: "A7" }),
      displayName(undefined, { noun: "Store", id: null }),
    ]).toEqual(["Store 154", "Store A7", "Unknown store"]);
  });
});

describe("summarySentence", () => {
  it("joins the clauses that hold as sentences", () => {
    expect(
      summarySentence([
        "2 stores need a reorder this week",
        false,
        "nothing is out of stock",
        null,
      ]),
    ).toBe("2 stores need a reorder this week. Nothing is out of stock.");
  });

  it("is null when no clause holds", () => {
    expect(summarySentence([false, null, " "])).toBeNull();
  });
});

describe("formatBucket", () => {
  it("names one bucket by its start", () => {
    expect([
      formatBucket("2026-04-05", "day"),
      formatBucket("2026-04-05", "week"),
      formatBucket("2026-04-01", "month"),
      formatBucket("2026-04-01", "quarter"),
    ]).toEqual(["Apr 5, 2026", "Week of Apr 5, 2026", "Apr 2026", "Q2 2026"]);
  });
});

describe("formatSpan", () => {
  it("states the whole periods a picker steps through", () => {
    expect(formatSpan("2024-12-01", "2026-04-01", "month")).toBe(
      "every whole month from Dec 2024 to Apr 2026",
    );
  });
});
