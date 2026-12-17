import { chartName, isDate } from "./charts";
import type { RenderRule } from "./rule";

// Past a turned axis title.
const TURNED_LABELS_MIN = 3;
// Hours, weekdays, ordinals, numbers and ranges are values in order, which an axis may turn.
const ORDERED_LABEL =
  /^(?:\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?|\d{1,2}:\d{2}|(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\.?|\d+(?:st|nd|rd|th)|[$€£]?-?[\d.,]+[%kmb]?(?:\s*[–-]\s*[$€£]?-?[\d.,]+[%kmb]?)?)$/i;

export const crowdedAxis: RenderRule<"crowded-axis"> = {
  name: "crowded-axis",
  fix: "draw many categories as a `row` chart, whose names read flat beside their bars, or as a table; keep the ones the question is about, such as the top and the bottom ten, and say how many more there are. Metabase can't turn a box plot sideways: give it a box per group one level up (a brand or a region, the entity in a drill-down or a second chart), or keep the boxes the question is about (the ten lowest medians, sorted by median, with how many more under it); when every entity matters, draw a table sorted by median with a small range bar on each row",
  check: ({ charts }) =>
    charts.flatMap((chart) => {
      const turned = chart.turned.filter(
        (text) => !isDate(text) && !ORDERED_LABEL.test(text.trim()),
      );
      return turned.length >= TURNED_LABELS_MIN
        ? [`${chartName(chart)} turns ${turned.length} labels to fit them on its axis.`]
        : [];
    }),
};
