import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PeriodPicker } from "../../packages/cli/skill-data/data-app/template/src/components/app";
import { frameWindow } from "../../packages/cli/skill-data/data-app/template/src/components/app/chart-card";
import { formatBucket } from "../../packages/cli/skill-data/data-app/template/src/kit/format";
import {
  RANGE_PRESETS,
  bucketsIn,
  completeWindow,
  resolveRange,
  windowAttributes,
} from "../../packages/cli/skill-data/data-app/template/src/kit/periods";
import type {
  CompleteWindow,
  PeriodUnit,
} from "../../packages/cli/skill-data/data-app/template/src/kit/periods";
import { trendOfQuery } from "../../packages/cli/skill-data/data-app/template/src/kit/query-trend";
import { pageScript } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import type { ViewFacts } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import {
  checkRender,
  formatRenderFinding,
} from "../../packages/cli/skill-data/data-app/template/scripts/render-rules";
import type { RenderSettings } from "../../packages/cli/skill-data/data-app/template/scripts/render/rule";

// Orders that end six hours into May: a monitor that opens on May reads it as a 98.6% drop.
const LAST_DATE = "2026-05-01T05:59:51+07:00";
const FIRST_DATE = "2024-12-01T08:12:00+07:00";
const MONITOR: RenderSettings = { brand: [], playbook: "monitor" };

type Window = ViewFacts["windows"][number];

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
    appShown: true,
    viewportWidth: 1440,
    pageWidth: 1440,
    overflowing: [],
    cutLeft: [],
    charts: [],
    errorText: "",
    loading: [],
    metabaseTables: [],
    firstScreen: { controls: 0, charts: 0, rows: 0, figures: 0, pickers: 0, blankPickers: 0 },
    periodNamed,
    windows,
    periodControls: 0,
    textPairs: [],
    cardSpace: [],
    gutters: [],
    pageSpace: [],
    spreads: [],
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
  it("fails a page whose picker lists every month the data touches, opening on its six-hour May", () => {
    const touched = bucketsIn(
      { firstBucket: "2024-12-01", lastBucket: "2026-05-01", lastDay: "2026-05-31" },
      "month",
    );
    const findings = checkRender([monitorPage("May 2026", pickerOn(touched))], MONITOR);
    expect(findings.map(formatRenderFinding)).toEqual([
      `FAIL partial-period desktop "Month" runs through 2026-05-31, but the data ends at ${LAST_DATE}: the data covers only part of its last period. Fix: open the period control on the last whole period: build its options with \`completeWindow\` or \`resolveRange\` (\`src/kit/periods.ts\`), pick the last by default, and hand the period part the data's last date (\`PeriodPicker\`'s and \`RangeBar\`'s \`lastDate\`, a trend \`Chart\`'s \`window\`); filter a trend's question to the whole buckets of \`resolveRange(…).trend\` (\`between\` its \`firstBucket\` and \`lastDay\`), not to the picked days; a control of your own spreads \`windowAttributes({ end, lastDate, unit })\` on its element.`,
    ]);
  });

  it("fails a picker that says nothing of the window it shows", () => {
    const findings = checkRender([monitorPage("May 2026", [])], MONITOR);
    expect(findings.map((finding) => finding.rule)).toEqual(["partial-period"]);
  });

  it("passes the same page built on whole months, which opens on April", () => {
    const whole = bucketsIn(
      completeWindow({ firstDate: FIRST_DATE, lastDate: LAST_DATE, unit: "month", count: "all" }),
      "month",
    );
    expect(checkRender([monitorPage("Apr 2026", pickerOn(whole))], MONITOR)).toEqual([]);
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

// An orders monitor of three months by week, its trend filtered to the range's days (Feb 1 – Apr 30)
// though its caption reads the whole weeks (Feb 1 – Apr 25), so its last point is the four days of
// the week of Apr 26.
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

  it("fails a trend of the range's days by week, its window ending with the range", () => {
    const { start, end, trendUnit } = threeMonths();
    const page = trendOn(ordersBy(trendUnit, start, end), end);
    expect(checkRender([page], MONITOR).map((finding) => finding.message)).toEqual([WEEK_FAIL]);
  });

  it("fails the same question when the page declares the whole weeks its question doesn't keep to", () => {
    const { start, end, trendUnit, trend } = threeMonths();
    const page = trendOn(ordersBy(trendUnit, start, end), trend.lastDay);
    expect(checkRender([page], MONITOR).map((finding) => finding.message)).toEqual([WEEK_FAIL]);
  });

  it("passes the trend filtered to its whole weeks", () => {
    const { trendUnit, trend } = threeMonths();
    expect(trend).toEqual({
      firstBucket: "2026-02-01",
      lastBucket: "2026-04-19",
      lastDay: "2026-04-25",
    });
    const page = trendOn(ordersBy(trendUnit, trend.firstBucket, trend.lastDay), trend.lastDay);
    expect(checkRender([page], MONITOR)).toEqual([]);
  });
});

describe("check:render's period facts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(Element.prototype, "checkVisibility");
    for (const name of ["__name", "dataAppPage", "dataAppFacts"]) {
      Reflect.deleteProperty(globalThis, name);
    }
  });

  it("reads the window a PeriodPicker states through the attributes windowAttributes writes", () => {
    render(
      <PeriodPicker
        unit="month"
        periods={["2026-03-01", "2026-04-01"]}
        lastDate={LAST_DATE}
        value="2026-04-01"
        onChange={() => {}}
        format={(period) => formatBucket(period, "month")}
      />,
    );
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ width: 120, height: 32 }),
    );
    Object.defineProperty(Element.prototype, "checkVisibility", {
      configurable: true,
      value: () => true,
    });
    new Function(pageScript())();
    const { windows } = globalThis.dataAppFacts.periodFacts(globalThis.dataAppPage);
    expect(windows).toEqual([
      { label: "Month", end: "2026-04-30", lastDate: LAST_DATE, unit: "month" },
    ]);
  });
});
