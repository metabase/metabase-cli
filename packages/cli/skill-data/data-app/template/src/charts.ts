import type { MetabaseCard } from "@metabase/embedding-sdk-react";

import { tokens } from "./tokens";

type CartesianCard = Extract<
  MetabaseCard,
  { visualization: "bar" | "line" | "area" | "combo" | "row" }
>;
type CartesianSettings = NonNullable<CartesianCard["visualizationSettings"]>;

// The theme's first chart color by its palette name, which Metabase reads over `color`, so the
// series follows the look's accent.
const ACCENT_SERIES = "accent0";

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
}

// The settings every bar, line, area, combo or row chart takes, so it reads as the app's chart and
// not Metabase's default: `visualizationSettings: chartSettings({ measure: "count", xTitle: "",
// yTitle: "Orders" })`.
export function chartSettings({
  measure,
  xTitle,
  yTitle,
  dates = false,
}: ChartLook): CartesianSettings {
  return {
    "graph.x_axis.title_text": xTitle,
    "graph.y_axis.title_text": yTitle,
    "graph.x_axis.axis_enabled": dates ? "compact" : true,
    series_settings: { [measure]: { color: tokens.accent, color_name: ACCENT_SERIES } },
  };
}
