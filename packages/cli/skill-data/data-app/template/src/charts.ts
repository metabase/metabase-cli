import type { MetabaseCard } from "@metabase/embedding-sdk-react";

import type { Tone } from "./tones";
import { tokens } from "./tokens";

type CartesianCard = Extract<
  MetabaseCard,
  { visualization: "bar" | "line" | "area" | "combo" | "row" }
>;
type CartesianSettings = NonNullable<CartesianCard["visualizationSettings"]>;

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
