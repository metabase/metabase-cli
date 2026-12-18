import { chartName, isDate } from "./charts";
import type { PageHelpers } from "./page";
import type { RenderRule } from "./rule";

// Runs in the page: how many of the app's own controls pick a date, a period or a range, by their
// kind or by what they say.
export function rangeFacts(page: PageHelpers) {
  const PERIOD_WORDS =
    /\b(?:days?|weeks?|months?|quarters?|years?|ytd|mtd|qtd|all time|today|yesterday|period|range|dates?|custom|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{4}|\d+\s*[dwmqy])\b/i;
  const DATE_INPUTS = 'input[type="date"], input[type="month"], input[type="week"]';
  const CONTROLS =
    'button, select, [role="radio"], [role="tab"], [role="combobox"], [role="option"], [role="switch"]';
  const said = [...document.querySelectorAll(CONTROLS)].filter((el) => {
    const words = `${el.getAttribute("aria-label") ?? ""} ${el.textContent ?? ""}`;
    return PERIOD_WORDS.test(words);
  });
  const controls = [...document.querySelectorAll(DATE_INPUTS), ...said].filter(
    (el) => page.isShown(el) && !page.inMetabase(el),
  );
  return { periodControls: controls.length };
}

// An axis over time names at least this many dates, so a chart with a date in a label or a title
// isn't read as a trend.
const DATE_TICKS_MIN = 3;
const BARE_NUMBER = /^\d+$/;

// Only a monitor's figures follow one range the reader picks.
export const noRange: RenderRule<"no-range"> = {
  name: "no-range",
  fix: "give the page its range: `RangeBar` (`src/components/app/range-bar.tsx`) above the figures, its presets counted back from the data's last date, and every figure's query over the range it picks; a page that shows one period picks it with `PeriodPicker`",
  check: ({ charts, periodControls }, { playbook }) => {
    if (playbook !== "monitor" || periodControls > 0) {
      return [];
    }
    const trend = charts.find(
      (chart) =>
        chart.texts.filter((text) => isDate(text) && !BARE_NUMBER.test(text.trim())).length >=
        DATE_TICKS_MIN,
    );
    return trend === undefined
      ? []
      : [`${chartName(trend)} runs over time, but nothing on the page picks the range it shows.`];
  },
};
