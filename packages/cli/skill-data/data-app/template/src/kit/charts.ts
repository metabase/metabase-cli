import type { MetabaseCard } from "@metabase/embedding-sdk-react";

import type { HueName } from "./palette";
import { toOklch, tokens } from "./tokens";

type CartesianCard = Extract<
  MetabaseCard,
  { visualization: "bar" | "line" | "area" | "combo" | "row" }
>;
type CartesianSettings = NonNullable<CartesianCard["visualizationSettings"]>;
type ScatterCard = Extract<MetabaseCard, { visualization: "scatter" }>;
type ScatterSettings = NonNullable<ScatterCard["visualizationSettings"]>;
type BoxplotCard = Extract<MetabaseCard, { visualization: "boxplot" }>;
type BoxplotSettings = NonNullable<BoxplotCard["visualizationSettings"]>;
type TableCard = Extract<MetabaseCard, { visualization: "table" | "pivot" | "object" | "list" }>;
type TableColumnSettings = NonNullable<
  NonNullable<TableCard["visualizationSettings"]>["table.columns"]
>;
type ColumnSettingsByKey = NonNullable<
  NonNullable<TableCard["visualizationSettings"]>["column_settings"]
>;

// The theme's first chart color by its palette name, which Metabase reads over `color`, so the
// series follows the look's accent.
const ACCENT_SERIES = "accent0";

// OKLCH chroma under which a chart color reads as a grey, with no hue to tell it by.
const GREY_CHROMA = 0.03;
const HALF_TURN = 180;

// Degrees of hue between two chart colors; a grey sits a half turn from any hue.
function hueApart(a: string, b: string): number {
  const [first, second] = [toOklch(a), toOklch(b)];
  const greys = [first, second].filter((color) => color.c < GREY_CHROMA).length;
  if (greys > 0) {
    return greys === 2 ? 0 : HALF_TURN;
  }
  const turn = Math.abs(first.h - second.h) % 360;
  return Math.min(turn, 360 - turn);
}

// The look's chart colors with their hues kept apart: the accent, the second, then each next the
// one whose hue is farthest from all before it. `tokens.charts` puts the accent's shade third, so a
// third series in it reads as the first.
function spreadByHue(colors: readonly string[]): string[] {
  const spread = colors.slice(0, 2);
  const rest = colors.slice(2);
  while (rest.length > 0) {
    const apart = rest.map((color) => Math.min(...spread.map((taken) => hueApart(color, taken))));
    const farthest = apart.indexOf(Math.max(...apart));
    spread.push(...rest.splice(farthest, 1));
  }
  return spread;
}

const SPREAD_COLORS = spreadByHue(tokens.charts);

// A color of the look for each value a chart is broken out by, or each part of a pie, in order,
// no two in one hue: `"pie.colors": valueColors(["active", "renovating", "paused"])`. A state never
// fills a series: values that mean good, bad or waiting take these too, and their names in the
// legend say which is which.
export function valueColors(values: readonly string[]): Record<string, string> {
  return Object.fromEntries(
    values.map((value, at) => [value, SPREAD_COLORS[at % SPREAD_COLORS.length]]),
  );
}

function seriesColors(series: Readonly<Record<string, HueName>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(series).map(([value, color]) => [value, tokens.hues[color]]),
  );
}

// Metabase's formatting for an axis of money: the currency's symbol, whole units.
function axisMoney(currency: string) {
  return { number_style: "currency", currency, currency_style: "symbol", decimals: 0 } as const;
}

// Keys Metabase applies that the SDK's settings types leave out. They travel in a spread, which
// the type doesn't check for extra keys.
interface UntypedAxisKeys {
  "graph.y_axis.axis_enabled"?: boolean;
  "graph.y_axis.unpin_from_zero"?: boolean;
  "graph.label_value_frequency"?: "all";
}

interface ChartLook {
  // The result column the chart draws: the aggregation's `name` when the query gives one, else
  // Metabase's own ("count", "sum"). Metabase otherwise colors it by a hash of that name, a
  // different hue on every chart.
  measure: string;
  // Each axis's title in words ("Orders", "Hour"), or "" where the panel's title already says it.
  // Metabase's own reads "Ordered At: Day" and "Sum of Net Revenue".
  xTitle: string;
  yTitle: string;
  // An x axis of dates: shortens month and day names, so more ticks fit.
  dates?: boolean;
  // A chart broken out by a category draws one series per value, named by the value itself,
  // which `measure` doesn't reach. `values` lists them, `["approved", "pending", "rejected"]`, and
  // gives each its own color of the look (`valueColors`). Unlisted, Metabase picks each by a hash
  // of its name, often two shades of one hue, and paints "pending" or "cancelled" a state's red.
  values?: readonly string[];
  // A value whose name implies a hue takes it over that: `{ lime: "green", grape: "purple" }`.
  series?: Readonly<Record<string, HueName>>;
  // A measure on a fixed scale draws the whole scale: `[1, 5]` for stars, `[0, 100]` for a score.
  // A tenth of a star then reads as the small wobble it is.
  scale?: readonly [number, number];
  // A line of a measure with no fixed scale, such as revenue by month: its axis fits the data
  // instead of starting at 0, where a 6% change reads flat. Metabase unpins only a line; bars
  // always start at 0, so a trend of such a measure is a line.
  fitted?: boolean;
  // 3 to 7 ordered categories, such as reviews by star rating: each bar carries its value, so the
  // y axis, which would only repeat them, goes.
  labelled?: boolean;
  // A measure of money, by its ISO code ("USD"): its axis and values read "$170,000", not
  // "170,000".
  currency?: string;
  // The result columns the chart is drawn by, as the result names them: the x axis's, then a
  // breakdown's, `["month"]` or `["month", "status"]`. The preview guesses them, but a released
  // app doesn't: a chart broken out by a number or a year asks "Which fields do you want to use?"
  // instead. They pin `measure` as the chart's one measure.
  dimensions?: readonly string[];
}

// Metabase's key for a result column's formatting.
function columnKey(name: string): string {
  return JSON.stringify(["name", name]);
}

// The settings every bar, line, area, combo or row chart takes, so it reads as the app's chart and
// not Metabase's default: `visualizationSettings: chartSettings({ measure: "count", xTitle: "",
// yTitle: "Orders" })`.
export function chartSettings({
  measure,
  xTitle,
  yTitle,
  dates = false,
  values = [],
  series = {},
  scale,
  fitted = false,
  labelled = false,
  currency,
  dimensions,
}: ChartLook): CartesianSettings {
  const colors = { ...valueColors(values), ...seriesColors(series) };
  const colored = Object.fromEntries(
    Object.entries(colors).map(([value, color]) => [value, { color }]),
  );
  const range =
    scale === undefined
      ? {}
      : {
          "graph.y_axis.auto_range": false,
          "graph.y_axis.min": scale[0],
          "graph.y_axis.max": scale[1],
        };
  const untyped: UntypedAxisKeys = {
    ...(fitted && { "graph.y_axis.unpin_from_zero": true }),
    ...(labelled && { "graph.y_axis.axis_enabled": false }),
    // Metabase drops a value that would crowd its neighbour, which leaves that bar with no number.
    ...(labelled && { "graph.label_value_frequency": "all" }),
  };
  return {
    ...untyped,
    ...range,
    ...(labelled && { "graph.show_values": true }),
    ...(dimensions !== undefined && {
      "graph.dimensions": [...dimensions],
      "graph.metrics": [measure],
    }),
    ...(currency !== undefined && {
      column_settings: { [columnKey(measure)]: axisMoney(currency) },
    }),
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
    "graph.x_axis.axis_enabled": dates ? "compact" : true,
    series_settings: {
      [measure]: { color: tokens.accent, color_name: ACCENT_SERIES },
      ...colored,
    },
  };
}

interface ScatterLook {
  // The result columns on each axis: two measures of the same entity, such as `orders` and
  // `avg_order` per account, each an aggregation's `name`.
  x: string;
  y: string;
  // Each axis's title in words. A scatter ignores column titles on its axes, so without these they
  // read "Count" and "Average of Net Amount".
  xTitle: string;
  yTitle: string;
  // A third measure that sizes each dot, such as `revenue`.
  size?: string;
  // A measure of money by its ISO code, on the axis it sits on: `{ x: "USD" }` reads "$150,000"
  // where Metabase's own reads "150,000".
  currency?: AxisCurrency;
}

type AxisCurrency = Partial<Record<"x" | "y", string>>;

// A scatter's axis titles. The SDK's scatter settings type leaves these keys out, though Metabase
// applies them, so they travel in a spread, which the type doesn't check for extra keys.
interface ScatterTitles {
  "graph.x_axis.title_text": string;
  "graph.y_axis.title_text": string;
}

// The settings a scatter takes, one dot per row in the look's accent: `visualizationSettings:
// scatterSettings({ x: "orders", y: "avg_order", xTitle: "Orders", yTitle: "Average order" })`.
export function scatterSettings({
  x,
  y,
  xTitle,
  yTitle,
  size,
  currency = {},
}: ScatterLook): ScatterSettings {
  const titles: ScatterTitles = {
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
  };
  const bubble = size === undefined ? {} : { "scatter.bubble": size };
  const axes: [string, string | undefined][] = [
    [x, currency.x],
    [y, currency.y],
  ];
  const money = Object.fromEntries(
    axes.flatMap(([column, code]) =>
      code === undefined ? [] : [[columnKey(column), axisMoney(code)]],
    ),
  );
  return {
    ...titles,
    ...bubble,
    ...(Object.keys(money).length > 0 && { column_settings: money }),
    "graph.dimensions": [x],
    "graph.metrics": [y],
    series_settings: { [y]: { color: tokens.accent, color_name: ACCENT_SERIES } },
  };
}

interface BoxplotLook {
  // The result column whose spread the boxes draw, such as `revenue` per account.
  measure: string;
  // Each axis's title in words, or "" where the panel's title already says it. Metabase's own read
  // "Account → Region" and "Sum of Net Amount".
  xTitle: string;
  yTitle: string;
}

// A box plot's axis titles and box color. The SDK's box plot settings type leaves these keys out,
// though Metabase applies them, so they travel in a spread, as a scatter's titles do.
interface BoxplotLookKeys {
  "graph.x_axis.title_text": string;
  "graph.y_axis.title_text": string;
  "graph.y_axis.unpin_from_zero": boolean;
  series_settings: Record<string, { color: string; color_name: string }>;
}

// The settings a box plot takes, one box per group in the look's accent with only its outliers
// drawn as dots: `visualizationSettings: boxplotSettings({ measure: "revenue", xTitle: "",
// yTitle: "Account revenue" })`.
export function boxplotSettings({ measure, xTitle, yTitle }: BoxplotLook): BoxplotSettings {
  const look: BoxplotLookKeys = {
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
    // Its axis fits the spread: from 0, accounts a few percent apart draw as flat lines.
    "graph.y_axis.unpin_from_zero": true,
    series_settings: { [measure]: { color: tokens.accent, color_name: ACCENT_SERIES } },
  };
  return { ...look, "boxplot.points_mode": "outliers" };
}

// `"table.columns"` for a Metabase table whose question returns more than it shows: the `shown`
// columns in that order, and the rest of the question's columns, named in `hidden`, turned off.
// On a phone, move a column a phone can do without to `hidden` (`useNarrow` in src/kit/ui.tsx) rather
// than scroll the table.
export function tableColumns(
  shown: readonly string[],
  hidden: readonly string[],
): TableColumnSettings {
  return [
    ...shown.map((name) => ({ name, enabled: true })),
    ...hidden.map((name) => ({ name, enabled: false })),
  ];
}

// `column_settings` that read each named result column as money in `currency`, its ISO code:
// `column_settings: moneyColumns(["amount"], "USD")` beside `"table.columns"` shows "$1,166,331.60"
// in every cell of a Metabase table, where Metabase's own reads "1,166,331.6".
export function moneyColumns(columns: readonly string[], currency: string): ColumnSettingsByKey {
  return Object.fromEntries(
    columns.map((column) => [
      columnKey(column),
      // In the header, Metabase moves the symbol to the column's title and leaves the cells bare.
      { number_style: "currency", currency, currency_style: "symbol", currency_in_header: false },
    ]),
  );
}
