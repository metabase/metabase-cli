import { isPeriodUnit, lastCompleteDay, lastDayOfBucket } from "../../src/kit/periods";
import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// Runs in the page: the first month the header or the KPI row names ("Apr 2026"), and what each
// period part says it shows, through `windowAttributes` (src/kit/periods.ts).
export function periodFacts(page: PageHelpers) {
  const NAMED_BAND = 480;
  const MONTH_YEAR = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}\b/;
  const named: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const holder = node.parentElement;
    const match = MONTH_YEAR.exec(node.textContent ?? "");
    if (
      holder === null ||
      match === null ||
      page.inMetabase(holder) ||
      holder.closest("svg") !== null
    ) {
      continue;
    }
    if (holder.getBoundingClientRect().top + window.scrollY < NAMED_BAND && page.isShown(holder)) {
      named.push(match[0]);
    }
  }
  const windows = [...document.querySelectorAll("[data-window-end][data-last-date]")].flatMap(
    (el) => {
      const end = el.getAttribute("data-window-end");
      const lastDate = el.getAttribute("data-last-date");
      if (end === null || lastDate === null || !page.isShown(el)) {
        return [];
      }
      const label = el.getAttribute("aria-label") ?? page.cardLabel(el);
      return [{ label, end, lastDate, unit: el.getAttribute("data-window-unit") }];
    },
  );
  return { periodNamed: named.length === 0 ? null : named[0], windows };
}

// Only a monitor's figures ask for a period picker.
export const partialPeriod: RenderRule<"partial-period"> = {
  name: "partial-period",
  fix: "open the period control on the last whole period: build its options with `completeWindow` or `resolveRange` (`src/kit/periods.ts`), pick the last by default, and hand the period part the data's last date (`PeriodPicker`'s and `RangeBar`'s `lastDate`, a trend `Chart`'s `window`); filter a trend's question to the whole buckets of `resolveRange(…).trend` (`between` its `firstBucket` and `lastDay`), not to the picked days; a control of your own spreads `windowAttributes({ end, lastDate, unit })` on its element",
  check: ({ windows, periodNamed }, { playbook }) => {
    const partial = windows.flatMap((window) => {
      const lastDay = lastCompleteDay(window.lastDate);
      if (lastDay !== null && window.end > lastDay) {
        return [
          `${quoted(window.label)} runs through ${window.end}, but the data ends at ${window.lastDate}: the data covers only part of its last period.`,
        ];
      }
      const { unit } = window;
      const bucketLast =
        unit !== null && isPeriodUnit(unit) ? lastDayOfBucket(window.end, unit) : null;
      return bucketLast !== null && bucketLast > window.end
        ? [
            `${quoted(window.label)} ends on ${window.end}, partway through its last ${unit} (to ${bucketLast}): its last point holds only part of one.`,
          ]
        : [];
    });
    const unsaid =
      periodNamed !== null && playbook === "monitor" && windows.length === 0
        ? [
            `The figures are for ${quoted(periodNamed)}, but no period part says the window it shows, so a partial last period can't be ruled out.`,
          ]
        : [];
    return [...partial, ...unsaid];
  },
};
