import { isPeriodUnit, lastCompleteDay, lastDayOfBucket } from "../../src/kit/periods";
import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// Runs in the page: the window each period part says it shows (`windowAttributes` in
// src/kit/periods.ts): the last day it covers and the data's last date.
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
  fix: "open on the last whole period: build the choices with `completeWindow` or `resolveRange` (`src/kit/periods.ts`) and default to the last; a trend's question keeps to `range.trend`'s whole buckets (`between` its `firstBucket` and `lastDay`), not the range's days; a period control spreads `windowAttributes({ end, lastDate, unit })` on its element",
  check: ({ windows }) =>
    windows.flatMap((window) => {
      const lastDay = lastCompleteDay(window.lastDate);
      if (lastDay !== null && window.end > lastDay) {
        return [
          `${quoted(window.label)} runs through ${window.end}, but the data ends at ${window.lastDate}: its last period holds only part of it.`,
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
