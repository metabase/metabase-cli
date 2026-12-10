import { describe, expect, it } from "vitest";

import { boxplotSettings, chartSettings, scatterSettings } from "./charts";
import { tokens } from "./tokens";

describe("chartSettings", () => {
  it("titles the axes in words and gives the measure the look's accent", () => {
    expect(
      chartSettings({ measure: "sum", xTitle: "", yTitle: "Net revenue", dates: true }),
    ).toEqual({
      "graph.x_axis.title_text": "",
      "graph.y_axis.title_text": "Net revenue",
      "graph.x_axis.axis_enabled": "compact",
      series_settings: { sum: { color: tokens.accent, color_name: "accent0" } },
    });
  });

  it("leaves a category axis to rotate its labels as they need", () => {
    expect(chartSettings({ measure: "count", xTitle: "Store", yTitle: "Orders" })).toEqual({
      "graph.x_axis.title_text": "Store",
      "graph.y_axis.title_text": "Orders",
      "graph.x_axis.axis_enabled": true,
      series_settings: { count: { color: tokens.accent, color_name: "accent0" } },
    });
  });

  it("colors a breakout's series by the tone each value means", () => {
    const settings = chartSettings({
      measure: "requests",
      xTitle: "",
      yTitle: "Requests",
      dates: true,
      series: { approved: "positive", pending: "warning", rejected: "negative" },
    });
    expect(settings.series_settings).toEqual({
      requests: { color: tokens.accent, color_name: "accent0" },
      approved: { color: tokens.positive },
      pending: { color: tokens.warning },
      rejected: { color: tokens.negative },
    });
  });
});

describe("scatterSettings", () => {
  it("puts one measure on each axis, titles both, and gives the dots the look's accent", () => {
    expect(
      scatterSettings({ x: "orders", y: "avg_order", xTitle: "Orders", yTitle: "Average order" }),
    ).toEqual({
      "graph.x_axis.title_text": "Orders",
      "graph.y_axis.title_text": "Average order",
      "graph.dimensions": ["orders"],
      "graph.metrics": ["avg_order"],
      series_settings: { avg_order: { color: tokens.accent, color_name: "accent0" } },
    });
  });

  it("sizes each dot by a third measure", () => {
    const settings = scatterSettings({
      x: "orders",
      y: "avg_order",
      xTitle: "Orders",
      yTitle: "Average order",
      size: "revenue",
    });
    expect(settings["scatter.bubble"]).toBe("revenue");
  });
});

describe("boxplotSettings", () => {
  it("titles the axes, gives the boxes the look's accent and draws only the outliers as dots", () => {
    expect(boxplotSettings({ measure: "revenue", xTitle: "", yTitle: "Store revenue" })).toEqual({
      "graph.x_axis.title_text": "",
      "graph.y_axis.title_text": "Store revenue",
      series_settings: { revenue: { color: tokens.accent, color_name: "accent0" } },
      "boxplot.points_mode": "outliers",
    });
  });
});
