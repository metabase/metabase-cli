import type { PageHelpers } from "./page";
import { quoted, quotedList } from "./rule";
import type { RenderRule } from "./rule";

// Runs in the page: a chart legend's labels that end in an ellipsis.
export function legendFacts(page: PageHelpers) {
  const legends = [...document.querySelectorAll("[data-testid='chart-legend']")]
    .filter(page.isShown)
    .map((legend) => ({
      chart: page.cardLabel(legend),
      truncated: [...legend.querySelectorAll("*")]
        .filter(
          (el) =>
            getComputedStyle(el).textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1,
        )
        .map(page.textOf),
    }));
  return { legends };
}

export const legendTruncated: RenderRule<"legend-truncated"> = {
  name: "legend-truncated",
  fix: "give a pie or a donut a card at least about 520px wide, beside a narrow chart rather than a table, or draw it as a `row` chart when its labels are long",
  check: ({ legends }) =>
    legends.flatMap((legend) =>
      legend.truncated.length > 0
        ? [`${quoted(legend.chart)} cuts its legend short: ${quotedList(legend.truncated, 3)}.`]
        : [],
    ),
};
