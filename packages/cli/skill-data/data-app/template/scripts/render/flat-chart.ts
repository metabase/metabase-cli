import { chartName, isDate, isSeriesColor, parseHex } from "./charts";
import type { Chart } from "./charts";
import type { RenderRule } from "./rule";

// Shorter than BAR_LENGTH_MIN, a shape is a marker or a legend swatch.
const FLAT_BARS_MIN = 3;
const FLAT_SHARE_MIN = 0.9;
const BAR_LENGTH_MIN = 24;
const BAR_ALIGN_PX = 1;

type Mark = Chart["marks"][number];

function aligned(a: number, b: number): boolean {
  return Math.abs(a - b) <= BAR_ALIGN_PX;
}

interface BarAxis {
  breadth: (mark: Mark) => number;
  base: (mark: Mark) => number;
  along: (mark: Mark) => number;
  length: (mark: Mark) => number;
}

const COLUMNS: BarAxis = {
  breadth: (mark) => mark.width,
  base: (mark) => mark.y + mark.height,
  along: (mark) => mark.x,
  length: (mark) => mark.height,
};

const ROWS: BarAxis = {
  breadth: (mark) => mark.height,
  base: (mark) => mark.x,
  along: (mark) => mark.y,
  length: (mark) => mark.width,
};

// A square is a dot, not a bar.
function barsOn(marks: Mark[], axis: BarAxis): Mark[] {
  const bars = marks.filter(
    (mark) => !aligned(mark.width, mark.height) && axis.length(mark) >= BAR_LENGTH_MIN,
  );
  const first = bars[0];
  if (first === undefined) {
    return [];
  }
  const row = bars.filter(
    (mark) =>
      aligned(axis.breadth(mark), axis.breadth(first)) &&
      aligned(axis.base(mark), axis.base(first)),
  );
  const spots = new Set(row.map((mark) => Math.round(axis.along(mark))));
  return spots.size === row.length ? row : [];
}

interface BarSeries {
  fill: string;
  axis: BarAxis;
  bars: Mark[];
}

// Stacked segments are parts of a total, not lengths to compare.
function isStacked(chart: Chart, { fill, axis, bars }: BarSeries): boolean {
  return chart.marks.some(
    (mark) =>
      mark.fill !== fill &&
      bars.some(
        (bar) =>
          aligned(axis.along(mark), axis.along(bar)) &&
          aligned(axis.breadth(mark), axis.breadth(bar)),
      ),
  );
}

// Beside another series, a flat one is the contrast the chart shows, and over time an even run
// is a steady trend.
function flatBars(chart: Chart): number | null {
  if (chart.texts.filter(isDate).length >= FLAT_BARS_MIN) {
    return null;
  }
  const series = new Map<string, Mark[]>();
  for (const mark of chart.marks) {
    const rgb = parseHex(mark.fill);
    if (rgb !== null && isSeriesColor(rgb)) {
      series.set(mark.fill, [...(series.get(mark.fill) ?? []), mark]);
    }
  }
  // A second series counts from two bars: its short bars may fall under the bar length.
  const barSeries = [...series].flatMap(([fill, marks]) =>
    [COLUMNS, ROWS]
      .map((axis): BarSeries => ({ fill, axis, bars: barsOn(marks, axis) }))
      .filter(({ bars }) => bars.length >= 2),
  );
  const only = barSeries.length === 1 ? barSeries[0] : undefined;
  if (only === undefined || only.bars.length < FLAT_BARS_MIN || isStacked(chart, only)) {
    return null;
  }
  const lengths = only.bars.map(only.axis.length);
  return Math.min(...lengths) < FLAT_SHARE_MIN * Math.max(...lengths) ? null : lengths.length;
}

export const flatChart: RenderRule<"flat-chart"> = {
  name: "flat-chart",
  fix: "say it in a sentence instead, in the region's note or the page's header (\"the four payment methods take about equal shares\"), and give the space to a question where the data has a shape: look at the data's spread before choosing what to chart",
  check: ({ charts }) =>
    charts.flatMap((chart) => {
      const flat = flatBars(chart);
      return flat === null
        ? []
        : [
            `${chartName(chart)} draws ${flat} bars within ${Math.round((1 - FLAT_SHARE_MIN) * 100)}% of each other's length: a chart that says only "they are about the same".`,
          ];
    }),
};
