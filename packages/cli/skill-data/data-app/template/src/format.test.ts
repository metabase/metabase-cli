import { describe, expect, it } from "vitest";

import {
  errorMessage,
  formatCompact,
  formatDay,
  formatMoney,
  formatMonth,
  formatNumber,
  formatPercent,
  humanize,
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
