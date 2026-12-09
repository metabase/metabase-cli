import { describe, expect, it } from "vitest";

import {
  displayName,
  errorMessage,
  formatCompact,
  formatDay,
  formatMoney,
  formatMonth,
  formatNumber,
  formatPercent,
  formatSigned,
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
