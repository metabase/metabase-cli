import { describe, expect, it } from "vitest";

import {
  boxplotSettings,
  chartSettings,
  scatterSettings,
  seriesColors,
  tableColumns,
} from "./charts";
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
  it("titles the axes, fits the spread, gives the boxes the look's accent and draws only the outliers", () => {
    expect(boxplotSettings({ measure: "revenue", xTitle: "", yTitle: "Store revenue" })).toEqual({
      "graph.x_axis.title_text": "",
      "graph.y_axis.title_text": "Store revenue",
      "graph.y_axis.unpin_from_zero": true,
      series_settings: { revenue: { color: tokens.accent, color_name: "accent0" } },
      "boxplot.points_mode": "outliers",
    });
  });
});

describe("chartSettings for Metabase's wrong defaults", () => {
  it("draws a fixed scale whole", () => {
    const settings = chartSettings({
      measure: "rating",
      xTitle: "",
      yTitle: "Stars",
      scale: [1, 5],
    });
    expect([
      settings["graph.y_axis.auto_range"],
      settings["graph.y_axis.min"],
      settings["graph.y_axis.max"],
    ]).toEqual([false, 1, 5]);
  });

  it("fits a line's axis to its data and labels each bar in place of a y axis", () => {
    expect([
      chartSettings({ measure: "sum", xTitle: "", yTitle: "", fitted: true }),
      chartSettings({ measure: "count", xTitle: "Stars", yTitle: "", labelled: true }),
    ]).toEqual([
      {
        "graph.y_axis.unpin_from_zero": true,
        "graph.x_axis.title_text": "",
        "graph.y_axis.title_text": "",
        "graph.x_axis.axis_enabled": true,
        series_settings: { sum: { color: tokens.accent, color_name: "accent0" } },
      },
      {
        "graph.y_axis.axis_enabled": false,
        "graph.label_value_frequency": "all",
        "graph.show_values": true,
        "graph.x_axis.title_text": "Stars",
        "graph.y_axis.title_text": "",
        "graph.x_axis.axis_enabled": true,
        series_settings: { count: { color: tokens.accent, color_name: "accent0" } },
      },
    ]);
  });

  it("pins the columns a released app draws by, with the measure as its one metric", () => {
    const settings = chartSettings({
      measure: "requests",
      xTitle: "",
      yTitle: "Requests",
      dimensions: ["week", "status"],
    });
    expect([settings["graph.dimensions"], settings["graph.metrics"]]).toEqual([
      ["week", "status"],
      ["requests"],
    ]);
  });

  it("formats a money measure in its currency, keyed by the result column's name", () => {
    expect(
      chartSettings({ measure: "net_revenue", xTitle: "", yTitle: "", currency: "USD" })
        .column_settings,
    ).toEqual({
      '["name","net_revenue"]': {
        number_style: "currency",
        currency: "USD",
        currency_style: "symbol",
        decimals: 0,
      },
    });
  });
});

describe("seriesColors", () => {
  it("colors a value by its tone, or by the hue its name implies", () => {
    expect(seriesColors({ rejected: "negative", matcha: "green" })).toEqual({
      rejected: tokens.negative,
      matcha: tokens.hues.green,
    });
  });
});

describe("tableColumns", () => {
  it("shows the named columns in order and turns the rest off", () => {
    expect(tableColumns(["name", "revenue"], ["city"])).toEqual([
      { name: "name", enabled: true },
      { name: "revenue", enabled: true },
      { name: "city", enabled: false },
    ]);
  });
});
