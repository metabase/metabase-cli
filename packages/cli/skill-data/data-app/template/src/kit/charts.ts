import type { MetabaseCard } from "@metabase/embedding-sdk-react";

import type { HueName } from "./palette";
import { tokens } from "./tokens";
import type { Tokens } from "./tokens";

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

type BreakoutMark = "fill" | "line";
type SeriesLists = Pick<Tokens, "accent" | "accentLine" | "breakout" | "charts">;

// One hue's shades don't part where lines cross, so lines always take the chart series.
export function breakoutColors(
  count: number,
  mark: BreakoutMark = "fill",
  { breakout, charts }: SeriesLists = tokens,
): readonly string[] {
  return mark === "fill" && count <= breakout.length ? breakout : charts;
}

export function valueColors(
  values: readonly string[],
  colors: readonly string[] = breakoutColors(values.length),
): Record<string, string> {
  // The values are the data's own, so one named `constructor` finds no color of Object's.
  const byValue: Record<string, string> = Object.create(null);
  // A value past the last color is left to Metabase, which colors it from its own palette: starting
  // the list over would give it a listed value's color.
  values.slice(0, colors.length).forEach((value, at) => {
    byValue[value] = colors[at];
  });
  return byValue;
}

interface SeriesColor {
  color: string;
  color_name?: string;
}

// The measure takes the series' first color. Metabase reads the theme's palette name over `color`,
// so a story's first shade goes without one.
function seriesLead({ charts }: SeriesLists): SeriesColor {
  return { color: charts[0], color_name: "accent0" };
}

export const MEASURE_COLOR = seriesLead(tokens);

function measureColor(shades: readonly string[] | undefined, lists: SeriesLists): SeriesColor {
  const first = shades?.[0];
  return first === undefined ? seriesLead(lists) : { color: first };
}

function thinned(color: string, { accent, accentLine }: SeriesLists): string {
  return color === accent ? accentLine : color;
}

// A line takes its bars' hue, deepened where that is the brand.
function lineColor(shades: readonly string[] | undefined, lists: SeriesLists): SeriesColor {
  if (shades !== undefined) {
    return measureColor(shades, lists);
  }
  const line = thinned(lists.charts[0], lists);
  return line === lists.charts[0] ? seriesLead(lists) : { color: line };
}

function axisMoney(currency: string, wholeUnits: boolean) {
  const money = { number_style: "currency", currency, currency_style: "symbol" } as const;
  return wholeUnits ? { ...money, decimals: 0 } : money;
}

// Keys Metabase applies that the SDK's settings types leave out. They travel in a spread, which
// the type doesn't check for extra keys.
export interface UntypedKeys {
  "graph.x_axis.title_text"?: string;
  "graph.y_axis.title_text"?: string;
  "graph.y_axis.axis_enabled"?: boolean;
  "graph.y_axis.unpin_from_zero"?: boolean;
  // Metabase otherwise drops a value that would crowd its neighbour.
  "graph.label_value_frequency"?: "all";
  series_settings?: Record<string, SeriesColor>;
}

interface ChartLook {
  measure: string;
  xTitle: string;
  yTitle: string;
  dates?: boolean;
  values?: readonly string[];
  series?: Readonly<Record<string, HueName>>;
  shades?: readonly string[];
  scale?: readonly [number, number];
  fitted?: boolean;
  line?: boolean;
  labelled?: boolean;
  currency?: string;
  wholeUnits?: boolean;
  hourOfDay?: string;
  // A released app runs the question saved, where Metabase can't tell a breakout by a number or a
  // year from a measure: the chart names the columns it is drawn by.
  dimensions: readonly string[];
}

function columnKey(name: string): string {
  return JSON.stringify(["name", name]);
}

export function chartSettings(
  {
    measure,
    xTitle,
    yTitle,
    dates = false,
    values = [],
    series = {},
    scale,
    fitted = false,
    line = false,
    labelled = false,
    currency,
    wholeUnits = false,
    hourOfDay,
    dimensions,
    shades,
  }: ChartLook,
  lists: SeriesLists = tokens,
): CartesianSettings {
  const colors = {
    ...valueColors(values, shades ?? breakoutColors(values.length, line ? "line" : "fill", lists)),
    ...Object.fromEntries(Object.entries(series).map(([value, hue]) => [value, tokens.hues[hue]])),
  };
  const colored = Object.fromEntries(
    Object.entries(colors).map(([value, color]) => [
      value,
      { color: line ? thinned(color, lists) : color },
    ]),
  );
  const columns = {
    ...(currency !== undefined && { [columnKey(measure)]: axisMoney(currency, wholeUnits) }),
    ...(hourOfDay !== undefined && { [columnKey(hourOfDay)]: { time_style: "h A" } }),
  };
  const untyped: UntypedKeys = {
    ...(fitted && { "graph.y_axis.unpin_from_zero": true }),
    ...(labelled && { "graph.y_axis.axis_enabled": false, "graph.label_value_frequency": "all" }),
  };
  return {
    ...untyped,
    ...(scale !== undefined && {
      "graph.y_axis.auto_range": false,
      "graph.y_axis.min": scale[0],
      "graph.y_axis.max": scale[1],
    }),
    ...(labelled && { "graph.show_values": true }),
    "graph.dimensions": [...dimensions],
    "graph.metrics": [measure],
    ...(Object.keys(columns).length > 0 && { column_settings: columns }),
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
    "graph.x_axis.axis_enabled": dates ? "compact" : true,
    series_settings: {
      [measure]: line ? lineColor(shades, lists) : measureColor(shades, lists),
      ...colored,
    },
  };
}

type AxisCurrency = Partial<Record<"x" | "y", string>>;
type AxisWholeUnits = Partial<Record<"x" | "y", boolean>>;

interface ScatterLook {
  x: string;
  y: string;
  xTitle: string;
  yTitle: string;
  size?: string;
  currency?: AxisCurrency;
  wholeUnits?: AxisWholeUnits;
}

export function scatterSettings({
  x,
  y,
  xTitle,
  yTitle,
  size,
  currency = {},
  wholeUnits = {},
  shades,
}: ScatterLook): ScatterSettings {
  const untyped: UntypedKeys = {
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
  };
  const money = {
    ...(currency.x !== undefined && {
      [columnKey(x)]: axisMoney(currency.x, wholeUnits.x === true),
    }),
    ...(currency.y !== undefined && {
      [columnKey(y)]: axisMoney(currency.y, wholeUnits.y === true),
    }),
  };
  return {
    ...untyped,
    ...(size !== undefined && { "scatter.bubble": size }),
    ...(Object.keys(money).length > 0 && { column_settings: money }),
    "graph.dimensions": [x],
    "graph.metrics": [y],
    series_settings: { [y]: lineColor(shades, tokens) },
  };
}

interface BoxplotLook {
  measure: string;
  xTitle: string;
  yTitle: string;
  // A story's chart shades: the boxes take the first.
  shades?: readonly string[];
}

export function boxplotSettings({ measure, xTitle, yTitle, shades }: BoxplotLook): BoxplotSettings {
  const untyped: UntypedKeys = {
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
    "graph.y_axis.unpin_from_zero": true,
    series_settings: { [measure]: measureColor(shades, tokens) },
  };
  return { ...untyped, "boxplot.points_mode": "outliers" };
}

export function tableColumns(
  shown: readonly string[],
  hidden: readonly string[],
): TableColumnSettings {
  return [
    ...shown.map((name) => ({ name, enabled: true })),
    ...hidden.map((name) => ({ name, enabled: false })),
  ];
}

export function moneyColumns(columns: readonly string[], currency: string): ColumnSettingsByKey {
  return Object.fromEntries(
    columns.map((column) => [
      columnKey(column),
      // Left to itself, Metabase puts the symbol in the column's title and leaves the cells bare.
      { ...axisMoney(currency, false), currency_in_header: false },
    ]),
  );
}
