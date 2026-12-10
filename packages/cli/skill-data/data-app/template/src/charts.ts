import type { MetabaseCard } from "@metabase/embedding-sdk-react";

import type { Tone } from "./tones";
import { tokens } from "./tokens";

type CartesianCard = Extract<
  MetabaseCard,
  { visualization: "bar" | "line" | "area" | "combo" | "row" }
>;
type CartesianSettings = NonNullable<CartesianCard["visualizationSettings"]>;
type ScatterCard = Extract<MetabaseCard, { visualization: "scatter" }>;
type ScatterSettings = NonNullable<ScatterCard["visualizationSettings"]>;
type BoxplotCard = Extract<MetabaseCard, { visualization: "boxplot" }>;
type BoxplotSettings = NonNullable<BoxplotCard["visualizationSettings"]>;

// The theme's first chart color by its palette name, which Metabase reads over `color`, so the
// series follows the look's accent.
const ACCENT_SERIES = "accent0";

const TONE_COLORS: Record<Tone, string> = {
  positive: tokens.positive,
  warning: tokens.warning,
  negative: tokens.negative,
  info: tokens.accent,
  neutral: tokens.textSecondary,
};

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
  // A chart broken out by a category draws one series per value, named by the value itself
  // ("approved", "pending"), which `measure` doesn't reach. Give each value the tone it means:
  // `{ approved: "positive", pending: "warning", rejected: "negative" }`.
  series?: Readonly<Record<string, Tone>>;
}

// The settings every bar, line, area, combo or row chart takes, so it reads as the app's chart and
// not Metabase's default: `visualizationSettings: chartSettings({ measure: "count", xTitle: "",
// yTitle: "Orders" })`.
export function chartSettings({
  measure,
  xTitle,
  yTitle,
  dates = false,
  series = {},
}: ChartLook): CartesianSettings {
  const toned = Object.fromEntries(
    Object.entries(series).map(([value, tone]) => [value, { color: TONE_COLORS[tone] }]),
  );
  return {
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
    "graph.x_axis.axis_enabled": dates ? "compact" : true,
    series_settings: {
      [measure]: { color: tokens.accent, color_name: ACCENT_SERIES },
      ...toned,
    },
  };
}

interface ScatterLook {
  // The result columns on each axis: two measures of the same entity, such as `orders` and
  // `avg_order` per store, each an aggregation's `name`.
  x: string;
  y: string;
  // Each axis's title in words. A scatter ignores column titles on its axes, so without these they
  // read "Count" and "Average of Net Amount".
  xTitle: string;
  yTitle: string;
  // A third measure that sizes each dot, such as `revenue`.
  size?: string;
}

// A scatter's axis titles. The SDK's scatter settings type leaves these keys out, though Metabase
// applies them, so they travel in a spread, which the type doesn't check for extra keys.
interface ScatterTitles {
  "graph.x_axis.title_text": string;
  "graph.y_axis.title_text": string;
}

// The settings a scatter takes, one dot per row in the look's accent: `visualizationSettings:
// scatterSettings({ x: "orders", y: "avg_order", xTitle: "Orders", yTitle: "Average order" })`.
export function scatterSettings({ x, y, xTitle, yTitle, size }: ScatterLook): ScatterSettings {
  const titles: ScatterTitles = {
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
  };
  const bubble = size === undefined ? {} : { "scatter.bubble": size };
  return {
    ...titles,
    ...bubble,
    "graph.dimensions": [x],
    "graph.metrics": [y],
    series_settings: { [y]: { color: tokens.accent, color_name: ACCENT_SERIES } },
  };
}

interface BoxplotLook {
  // The result column whose spread the boxes draw, such as `revenue` per store.
  measure: string;
  // Each axis's title in words, or "" where the panel's title already says it. Metabase's own read
  // "Store → City" and "Sum of Net Amount".
  xTitle: string;
  yTitle: string;
}

// A box plot's axis titles and box color. The SDK's box plot settings type leaves these keys out,
// though Metabase applies them, so they travel in a spread, as a scatter's titles do.
interface BoxplotLookKeys {
  "graph.x_axis.title_text": string;
  "graph.y_axis.title_text": string;
  series_settings: Record<string, { color: string; color_name: string }>;
}

// The settings a box plot takes, one box per group in the look's accent with only its outliers
// drawn as dots: `visualizationSettings: boxplotSettings({ measure: "revenue", xTitle: "",
// yTitle: "Store revenue" })`.
export function boxplotSettings({ measure, xTitle, yTitle }: BoxplotLook): BoxplotSettings {
  const look: BoxplotLookKeys = {
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
    series_settings: { [measure]: { color: tokens.accent, color_name: ACCENT_SERIES } },
  };
  return { ...look, "boxplot.points_mode": "outliers" };
}
