import { isPeriodUnit, lastCompleteDay, lastDayOfBucket } from "../../src/kit/periods";
import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// What each period part says it shows, through `windowAttributes` (src/kit/periods.ts).
export function periodFacts(page: PageHelpers) {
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
  return { windows };
}

export const partialPeriod: RenderRule<"partial-period"> = {
  name: "partial-period",
  fix: "open the period control on the last whole period: build its options with `completeWindow` or `resolveRange` (`src/kit/periods.ts`) and pick the last by default; filter a trend's question to the whole buckets of `resolveRange(…).trend` (`between` its `firstBucket` and `lastDay`), not to the picked days; a period control spreads `windowAttributes({ end, lastDate, unit })` on its element",
  check: ({ windows }) =>
    windows.flatMap((window) => {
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
    }),
};
