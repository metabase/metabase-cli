import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PeriodPicker } from "../../packages/cli/skill-data/data-app/template/src/components/app";
import { frameWindow } from "../../packages/cli/skill-data/data-app/template/src/components/app/chart-card";
import { formatBucket } from "../../packages/cli/skill-data/data-app/template/src/kit/format";
import {
  RANGE_PRESETS,
  bucketsIn,
  completeWindow,
  resolveRange,
  trendOfQuery,
  windowAttributes,
} from "../../packages/cli/skill-data/data-app/template/src/kit/periods";
import type {
  CompleteWindow,
  PeriodUnit,
} from "../../packages/cli/skill-data/data-app/template/src/kit/periods";
import type { ViewFacts } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import {
  checkRender,
  formatRenderFinding,
} from "../../packages/cli/skill-data/data-app/template/scripts/render-rules";

// GLM's p1 monitor: its orders end six hours into May, and it opened on May, read as a 98.6% drop.
const LAST_DATE = "2026-05-01T05:59:51+07:00";
const FIRST_DATE = "2024-12-01T08:12:00+07:00";
const TOKENS = { accent: "#509ee3", chart: ["#509ee3"], tones: {} };

type Window = ViewFacts["windows"][number];

// What check:render reads of a period part: the attributes `windowAttributes` sets.
function windowsIn(container: HTMLElement): Window[] {
  return [...container.querySelectorAll("[data-window-end][data-last-date]")].flatMap((el) => {
    const label = el.getAttribute("aria-label");
    const end = el.getAttribute("data-window-end");
    const lastDate = el.getAttribute("data-last-date");
    const unit = el.getAttribute("data-window-unit");
    return label === null || end === null || lastDate === null
      ? []
      : [{ label, end, lastDate, unit }];
  });
}

function monitorPage(periodNamed: string, windows: Window[]): ViewFacts {
  return {
    view: "desktop",
    viewportWidth: 1440,
    pageWidth: 1440,
    overflowing: [],
    charts: [],
    bodyText: "Sales",
    loading: 0,
    lists: [],
    ownTables: [],
    metabaseTables: [],
    cardLists: [],
    cardWalls: [],
    legends: [],
    blankButtons: [],
    bubbles: [],
    periodNamed,
    windows,
    textPairs: [],
  };
}

function pickerOn(periods: string[]): Window[] {
  const { container } = render(
    <PeriodPicker
      unit="month"
      periods={periods}
      lastDate={LAST_DATE}
      value={periods[periods.length - 1]}
      onChange={() => {}}
      format={(period) => formatBucket(period, "month")}
    />,
  );
  return windowsIn(container);
}

describe("a monitor opening on a partial period", () => {
  it("fails GLM's page: a picker of every month the data touches, opening on its six-hour May", () => {
    const touched = bucketsIn(
      { firstBucket: "2024-12-01", lastBucket: "2026-05-01", lastDay: "2026-05-31" },
      "month",
    );
    const findings = checkRender([monitorPage("May 2026", pickerOn(touched))], TOKENS, "monitor");
    expect(findings.map(formatRenderFinding)).toEqual([
      `FAIL partial-period desktop "Month" runs through 2026-05-31, but the data ends at ${LAST_DATE}: its last period holds only part of it. Fix: open on the last whole period: build the choices with \`completeWindow\` or \`resolveRange\` (\`src/kit/periods.ts\`), default to the last, and hand the period part the data's last date (\`PeriodPicker\`'s and \`RangeBar\`'s \`lastDate\`, a trend \`Chart\`'s \`window\`); a trend's question keeps to \`range.trend\`'s whole buckets (\`between\` its \`firstBucket\` and \`lastDay\`), not the range's days; a control of your own spreads \`windowAttributes({ end, lastDate, unit })\` on its element.`,
    ]);
  });

  it("fails GLM's own picker too, which says nothing of the window it shows", () => {
    const findings = checkRender([monitorPage("May 2026", [])], TOKENS, "monitor");
    expect(findings.map((finding) => finding.rule)).toEqual(["partial-period"]);
  });

  it("passes the same page built on whole months, which opens on April", () => {
    const whole = bucketsIn(
      completeWindow({ firstDate: FIRST_DATE, lastDate: LAST_DATE, unit: "month", count: "all" }),
      "month",
    );
    expect(checkRender([monitorPage("Apr 2026", pickerOn(whole))], TOKENS, "monitor")).toEqual([]);
  });
});

// The orders count by `unit` between two days, as `useMetabaseQueryObject` builds it.
function ordersBy(unit: PeriodUnit, start: string, end: string): unknown {
  const orderedAt = { "base-type": "type/DateTimeWithLocalTZ" };
  return {
    "lib/type": "mbql/query",
    database: 2,
    stages: [
      {
        "lib/type": "mbql.stage/mbql",
        "source-table": 9,
        aggregation: [["count", { "lib/uuid": "a1", name: "orders" }]],
        breakout: [["field", { ...orderedAt, "lib/uuid": "b1", "temporal-unit": unit }, 75]],
        filters: [["between", { "lib/uuid": "c1" }, ["field", orderedAt, 75], start, end]],
      },
    ],
  };
}

// The diversity run's orders monitor: three months by week, its trend filtered to the range's days
// (Feb 1 – Apr 30) though its caption read the whole weeks (Feb 1 – Apr 25), so its last point was
// the four days of the week of Apr 26.
describe("a trend whose last bucket runs past its window", () => {
  interface ThreeMonths {
    start: string;
    end: string;
    trendUnit: PeriodUnit;
    trend: CompleteWindow;
  }

  function threeMonths(): ThreeMonths {
    const range = resolveRange(
      { kind: "preset", key: "3m" },
      { presets: RANGE_PRESETS, firstDate: FIRST_DATE, lastDate: LAST_DATE },
    );
    if (range === null || range.trend === null) {
      throw new Error("3 months resolved to no range or no whole week");
    }
    return { start: range.start, end: range.end, trendUnit: range.trendUnit, trend: range.trend };
  }

  // What check:render reads of the chart: the frame's window, from its question and the page's.
  function trendOn(query: unknown, declaredEnd: string): ViewFacts {
    const window = frameWindow({ end: declaredEnd, lastDate: LAST_DATE }, trendOfQuery(query));
    const { container } = render(<div aria-label="Orders by week" {...windowAttributes(window)} />);
    return monitorPage("Apr 2026", windowsIn(container));
  }

  const WEEK_FAIL =
    '"Orders by week" ends on 2026-04-30, partway through its last week (to 2026-05-02): its last point holds only part of one.';

  it("fails the run's trend: the range's days by week, its window ending with the range", () => {
    const { start, end, trendUnit } = threeMonths();
    const page = trendOn(ordersBy(trendUnit, start, end), end);
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      WEEK_FAIL,
    ]);
  });

  it("fails the same question when the page declares the whole weeks its question doesn't keep to", () => {
    const { start, end, trendUnit, trend } = threeMonths();
    const page = trendOn(ordersBy(trendUnit, start, end), trend.lastDay);
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      WEEK_FAIL,
    ]);
  });

  it("passes the trend filtered to its whole weeks", () => {
    const { trendUnit, trend } = threeMonths();
    expect(trend).toEqual({
      firstBucket: "2026-02-01",
      lastBucket: "2026-04-19",
      lastDay: "2026-04-25",
    });
    const page = trendOn(ordersBy(trendUnit, trend.firstBucket, trend.lastDay), trend.lastDay);
    expect(checkRender([page], TOKENS, "monitor")).toEqual([]);
  });
});
