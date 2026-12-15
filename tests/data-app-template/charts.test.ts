import { describe, expect, it } from "vitest";

import {
  boxplotSettings,
  chartSettings,
  moneyColumns,
  scatterSettings,
  tableColumns,
  valueColors,
} from "../../packages/cli/skill-data/data-app/template/src/kit/charts";
import {
  storyPalette,
  tokens,
} from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";

const teal = storyPalette("teal");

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

  it("colors a breakout's series by the hue each value's name implies", () => {
    const settings = chartSettings({
      measure: "cups",
      xTitle: "",
      yTitle: "Cups",
      dates: true,
      series: { matcha: "green", taro: "purple" },
    });
    expect(settings.series_settings).toEqual({
      cups: { color: tokens.accent, color_name: "accent0" },
      matcha: { color: tokens.hues.green },
      taro: { color: tokens.hues.purple },
    });
  });

  it("gives each listed value of a breakout its own color, and a named hue over it", () => {
    const settings = chartSettings({
      measure: "claims",
      xTitle: "",
      yTitle: "Claims",
      values: ["approved", "pending", "lime"],
      series: { lime: "green" },
    });
    expect(settings.series_settings).toEqual({
      claims: { color: tokens.accent, color_name: "accent0" },
      approved: { color: tokens.charts[0] },
      pending: { color: tokens.charts[1] },
      lime: { color: tokens.hues.green },
    });
  });
});

describe("chartSettings and boxplotSettings with a story's shades", () => {
  it("draws the measure in the first shade, with no palette name to read over it, and each value in its own", () => {
    const settings = chartSettings({
      measure: "orders",
      xTitle: "",
      yTitle: "Orders",
      values: ["walk-in", "delivery"],
      shades: teal.series,
    });
    expect(settings.series_settings).toEqual({
      orders: { color: teal.series[0] },
      "walk-in": { color: teal.series[0] },
      delivery: { color: teal.series[1] },
    });
  });

  it("draws the boxes in the first shade", () => {
    expect(
      boxplotSettings({ measure: "revenue", xTitle: "", yTitle: "Revenue", shades: teal.series }),
    ).toEqual({
      "graph.x_axis.title_text": "",
      "graph.y_axis.title_text": "Revenue",
      "graph.y_axis.unpin_from_zero": true,
      series_settings: { revenue: { color: teal.series[0] } },
      "boxplot.points_mode": "outliers",
    });
  });
});

describe("valueColors", () => {
  it("colors the values in Metabase's series order", () => {
    expect(valueColors(["approved", "pending", "rejected", "paid"])).toEqual({
      approved: "#509EE3",
      pending: "#88BF4D",
      rejected: "#A989C5",
      paid: "#EF8C8C",
    });
  });

  it("colors the values in a story's ordered shades, palest first", () => {
    expect(valueColors(["1 star", "2 stars", "3 stars"], teal.ordered)).toEqual({
      "1 star": teal.ordered[0],
      "2 stars": teal.ordered[1],
      "3 stars": teal.ordered[2],
    });
  });

  it("starts over past the look's last color", () => {
    const values = Array.from({ length: tokens.charts.length + 1 }, (_, at) => `vendor ${at}`);
    const colors = valueColors(values);
    expect(colors[`vendor ${tokens.charts.length}`]).toBe(colors["vendor 0"]);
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

  it("formats the axis a money measure sits on in its currency, in whole units", () => {
    const settings = scatterSettings({
      x: "spend",
      y: "orders",
      xTitle: "Spend",
      yTitle: "Orders",
      currency: { x: "USD" },
    });
    expect(settings.column_settings).toEqual({
      '["name","spend"]': {
        number_style: "currency",
        currency: "USD",
        currency_style: "symbol",
        decimals: 0,
      },
    });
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

describe("tableColumns", () => {
  it("shows the named columns in order and turns the rest off", () => {
    expect(tableColumns(["name", "revenue"], ["city"])).toEqual([
      { name: "name", enabled: true },
      { name: "revenue", enabled: true },
      { name: "city", enabled: false },
    ]);
  });
});

describe("moneyColumns", () => {
  it("formats each named column as money with its symbol in every cell", () => {
    expect(moneyColumns(["amount", "approved_amount"], "EUR")).toEqual({
      '["name","amount"]': {
        number_style: "currency",
        currency: "EUR",
        currency_style: "symbol",
        currency_in_header: false,
      },
      '["name","approved_amount"]': {
        number_style: "currency",
        currency: "EUR",
        currency_style: "symbol",
        currency_in_header: false,
      },
    });
  });
});
