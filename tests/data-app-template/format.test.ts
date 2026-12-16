import { describe, expect, it } from "vitest";

import {
  formatBucket,
  formatDay,
  formatMoney,
  formatNumber,
  formatPercent,
  formatSigned,
  formatWindow,
} from "../../packages/cli/skill-data/data-app/template/src/kit/format";

describe("number formatters", () => {
  it("format a value", () => {
    expect([
      formatNumber(14012),
      formatNumber(4.256, 1),
      formatMoney(1234.5),
      formatPercent(0.125),
    ]).toEqual(["14,012", "4.3", "$1,234.50", "12.5%"]);
  });

  it("show a missing or non-finite value as a dash, and 0 as a value", () => {
    expect([
      formatNumber(null),
      formatMoney(undefined),
      formatPercent(Number.NaN),
      formatNumber(Number.POSITIVE_INFINITY),
      formatNumber(0),
    ]).toEqual(["–", "–", "–", "–", "0"]);
  });
});

it("formats the day a date is written with, and a missing or unreadable one as a dash", () => {
  expect([
    formatDay("2026-05-01T23:30:00-07:00"),
    formatDay(null),
    formatDay("last month"),
  ]).toEqual(["May 1, 2026", "–", "–"]);
});

describe("formatWindow", () => {
  it("writes the days a complete window covers, and a dash for one still to be found", () => {
    expect([
      formatWindow({ firstBucket: "2025-01-01", lastBucket: "2025-12-01", lastDay: "2025-12-31" }),
      formatWindow({ firstBucket: "2024-10-01", lastBucket: "2025-09-01", lastDay: "2025-09-30" }),
      formatWindow(null),
    ]).toEqual(["Jan 1 – Dec 31, 2025", "Oct 1, 2024 – Sep 30, 2025", "–"]);
  });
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

  it("writes no sign for a change that rounds to no change", () => {
    expect([formatSigned(0.3), formatSigned(-0.004, formatMoney)]).toEqual(["0", "$0.00"]);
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
