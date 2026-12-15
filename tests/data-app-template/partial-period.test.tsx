import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PeriodPicker } from "../../packages/cli/skill-data/data-app/template/src/components/app";
import { formatBucket } from "../../packages/cli/skill-data/data-app/template/src/kit/format";
import {
  bucketsIn,
  completeWindow,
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
    return label === null || end === null || lastDate === null ? [] : [{ label, end, lastDate }];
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
    metabaseTables: [],
    regions: [],
    panels: [],
    uiColors: ["#2f6fd0"],
    clips: [],
    legends: [],
    bars: [],
    blankButtons: [],
    marks: [],
    bubbles: [],
    periodNamed,
    periodControl: true,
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
      `FAIL partial-period desktop "Month" runs through 2026-05-31, but the data ends at ${LAST_DATE}: its last period holds only part of it. Fix: open on the last whole period: build the choices with \`completeWindow\` or \`resolveRange\` (\`src/kit/periods.ts\`), default to the last, and hand the period part the data's last date (\`PeriodPicker\`'s and \`RangeBar\`'s \`lastDate\`, a trend \`Chart\`'s \`window\`); a control of your own spreads \`windowAttributes({ end, lastDate })\` on its element.`,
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
