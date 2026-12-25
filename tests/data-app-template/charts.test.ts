import { describe, expect, expectTypeOf, it } from "vitest";

import {
  boxplotSettings,
  breakoutColors,
  chartSettings,
  moneyColumns,
  scatterSettings,
  tableColumns,
  valueColors,
} from "../../packages/cli/skill-data/data-app/template/src/kit/charts";
import { storyPalette } from "../../packages/cli/skill-data/data-app/template/src/kit/story";
import {
  deriveTokens,
  tokens,
} from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import {
  lookFromInstance,
  readInstanceLook,
} from "../../packages/cli/skill-data/data-app/template/scripts/instance-look";

const LEAD = { color: tokens.charts[0], color_name: "accent0" };
const MONEY = { number_style: "currency", currency: "USD", currency_style: "symbol" };
const NONE = { dimensions: ["x"], xTitle: "", yTitle: "" };
const MEASURE_333 = { color: "#333333", color_name: "accent0" };

function plain(measure: string) {
  return {
    "graph.dimensions": ["x"],
    "graph.metrics": [measure],
    "graph.x_axis.title_text": "",
    "graph.y_axis.title_text": "",
    "graph.x_axis.axis_enabled": true,
    series_settings: { [measure]: LEAD },
  };
}

const teal = storyPalette("teal");

describe("chartSettings", () => {
  it("titles the axes in words and gives the measure the series' first color", () => {
    expect(
      chartSettings({ measure: "count", dimensions: ["store"], xTitle: "Store", yTitle: "Orders" }),
    ).toEqual({
      "graph.dimensions": ["store"],
      "graph.metrics": ["count"],
      "graph.x_axis.title_text": "Store",
      "graph.y_axis.title_text": "Orders",
      "graph.x_axis.axis_enabled": true,
      series_settings: { count: LEAD },
    });
  });

  it("compacts a date axis", () => {
    expect(
      chartSettings({
        measure: "sum",
        dimensions: ["month"],
        xTitle: "",
        yTitle: "Net revenue",
        dates: true,
      }),
    ).toEqual({
      "graph.dimensions": ["month"],
      "graph.metrics": ["sum"],
      "graph.x_axis.title_text": "",
      "graph.y_axis.title_text": "Net revenue",
      "graph.x_axis.axis_enabled": "compact",
      series_settings: { sum: LEAD },
    });
  });

  it("gives each listed value of a breakout its own color, and a named hue over it", () => {
    const settings = chartSettings({
      measure: "claims",
      dimensions: ["month", "status"],
      xTitle: "",
      yTitle: "Claims",
      values: ["approved", "pending", "lime"],
      series: { lime: "green" },
    });
    expect(settings.series_settings).toEqual({
      claims: LEAD,
      approved: { color: tokens.charts[0] },
      pending: { color: tokens.charts[1] },
      lime: { color: tokens.hues.green },
    });
  });

  it("draws a line in the brand's line color, a breakout's lines in the chart series", () => {
    const settings = chartSettings({
      measure: "m",
      ...NONE,
      values: ["approved", "pending"],
      line: true,
    });
    expect(settings.series_settings).toEqual({
      m: { color: tokens.accentLine },
      approved: { color: tokens.accentLine },
      pending: { color: tokens.charts[1] },
    });
  });

  it("colors a breakout from the lists it's handed: a fill's breakout list and a line's chart series", () => {
    const lists = { ...tokens, breakout: ["#111111", "#222222"], charts: ["#333333", "#444444"] };
    const values = ["approved", "pending"];
    expect([
      chartSettings({ measure: "m", ...NONE, values }, lists).series_settings,
      chartSettings({ measure: "m", ...NONE, values, line: true }, lists).series_settings,
    ]).toEqual([
      { m: MEASURE_333, approved: { color: "#111111" }, pending: { color: "#222222" } },
      { m: MEASURE_333, approved: { color: "#333333" }, pending: { color: "#444444" } },
    ]);
  });

  it("draws a measure's line in its bars' hue where the instance's first chart color isn't the brand", () => {
    const instance = deriveTokens(
      lookFromInstance(
        readInstanceLook(
          JSON.stringify({ "application-colors": { brand: "#1A6B54", accent0: "#5B8DEF" } }),
        ),
        null,
      ),
    );
    const settings = (line: boolean) =>
      chartSettings({ measure: "m", ...NONE, line }, instance).series_settings;
    expect([settings(false), settings(true)]).toEqual([
      { m: { color: "#5B8DEF", color_name: "accent0" } },
      { m: { color: "#5B8DEF", color_name: "accent0" } },
    ]);
  });

  it("fits a trend to its range instead of pinning it to zero", () => {
    expect(chartSettings({ measure: "m", ...NONE, fitted: true })).toEqual({
      ...plain("m"),
      "graph.y_axis.unpin_from_zero": true,
    });
  });

  it("draws a fixed scale whole", () => {
    expect(chartSettings({ measure: "m", ...NONE, scale: [1, 5] })).toEqual({
      ...plain("m"),
      "graph.y_axis.auto_range": false,
      "graph.y_axis.min": 1,
      "graph.y_axis.max": 5,
    });
  });

  it("labels each bar in place of the value axis", () => {
    expect(chartSettings({ measure: "m", ...NONE, labelled: true })).toEqual({
      ...plain("m"),
      "graph.y_axis.axis_enabled": false,
      "graph.label_value_frequency": "all",
      "graph.show_values": true,
    });
  });

  it("formats money with Metabase's decimals", () => {
    expect(chartSettings({ measure: "avg", ...NONE, currency: "USD" })).toEqual({
      ...plain("avg"),
      column_settings: { '["name","avg"]': MONEY },
    });
  });

  it("formats money in whole units when asked", () => {
    expect(
      chartSettings({ measure: "revenue", ...NONE, currency: "USD", wholeUnits: true }),
    ).toEqual({
      ...plain("revenue"),
      column_settings: { '["name","revenue"]': { ...MONEY, decimals: 0 } },
    });
  });

  it("names an hour-of-day axis by its hour", () => {
    expect(
      chartSettings({ measure: "m", ...NONE, hourOfDay: "hour", dimensions: ["hour"] }),
    ).toEqual({
      ...plain("m"),
      "graph.dimensions": ["hour"],
      column_settings: { '["name","hour"]': { time_style: "h A" } },
    });
  });
});

// The keys a value of `T` can't leave out.
type RequiredKeys<T> = {
  [K in keyof T]-?: Record<never, never> extends Pick<T, K> ? never : K;
}[keyof T];

describe("chartSettings' look", () => {
  it("can't be called without the columns the chart is drawn by", () => {
    expectTypeOf<RequiredKeys<Parameters<typeof chartSettings>[0]>>().toEqualTypeOf<
      "measure" | "xTitle" | "yTitle" | "dimensions"
    >();
  });
});

describe("chartSettings and boxplotSettings with a story's shades", () => {
  it("draws the measure in the first shade, with no palette name to read over it, and each value in its own", () => {
    const settings = chartSettings({
      measure: "orders",
      dimensions: ["month", "channel"],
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
  it("hands out the colors in order, and none past the last", () => {
    expect(valueColors(["approved", "pending", "rejected"], ["#111111", "#222222"])).toEqual({
      approved: "#111111",
      pending: "#222222",
    });
  });

  it("finds no color for a value no one listed, whatever it is named", () => {
    const colors = valueColors(["approved"], ["#111111"]);
    expect([colors.constructor, colors.toString, colors.__proto__]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("breakoutColors", () => {
  const violet = deriveTokens(lookFromInstance(readInstanceLook("none"), "#7C3AED"));

  it("fills a breakout the requested color's shades hold with them", () => {
    expect(breakoutColors(4, "fill", violet)).toEqual(["#7C3AED", "#5513C6", "#9D6BF2", "#2F007F"]);
  });

  it("gives a breakout longer than the shades the chart series", () => {
    expect(breakoutColors(5, "fill", violet)).toEqual(violet.charts);
  });

  it("gives a breakout's lines the chart series", () => {
    expect(breakoutColors(4, "line", violet)).toEqual(violet.charts);
  });
});

describe("a pale brand's series", () => {
  it("takes one color in every mark: the line and dots, the bars, and a breakout's fill and lines", () => {
    const yellow = deriveTokens(
      lookFromInstance(
        readInstanceLook(JSON.stringify({ "application-colors": { brand: "#FFCC00" } })),
        null,
      ),
    );
    expect({
      line: yellow.accentLine,
      bars: yellow.charts[0],
      breakoutFill: breakoutColors(3, "fill", yellow)[0],
      breakoutLine: breakoutColors(3, "line", yellow)[0],
    }).toEqual({
      line: "#BC8A00",
      bars: "#BC8A00",
      breakoutFill: "#BC8A00",
      breakoutLine: "#BC8A00",
    });
  });
});

describe("scatterSettings", () => {
  const AXES = { x: "spend", y: "avg_order", xTitle: "Spend", yTitle: "Average order" };
  const PLAIN = {
    "graph.x_axis.title_text": "Spend",
    "graph.y_axis.title_text": "Average order",
    "graph.dimensions": ["spend"],
    "graph.metrics": ["avg_order"],
    series_settings: { avg_order: { color: tokens.accentLine } },
  };

  it("puts one measure on each axis and titles both", () => {
    expect(scatterSettings(AXES)).toEqual(PLAIN);
  });

  it("sizes the dots by a third measure", () => {
    expect(scatterSettings({ ...AXES, size: "revenue" })).toEqual({
      ...PLAIN,
      "scatter.bubble": "revenue",
    });
  });

  it("formats each money axis, in whole units where asked", () => {
    expect(
      scatterSettings({ ...AXES, currency: { x: "USD", y: "USD" }, wholeUnits: { x: true } }),
    ).toEqual({
      ...PLAIN,
      column_settings: {
        '["name","spend"]': { ...MONEY, decimals: 0 },
        '["name","avg_order"]': MONEY,
      },
    });
  });
});

describe("boxplotSettings", () => {
  it("titles the axes, fits the spread, gives the boxes the series' first color and draws only the outliers", () => {
    expect(boxplotSettings({ measure: "revenue", xTitle: "", yTitle: "Store revenue" })).toEqual({
      "graph.x_axis.title_text": "",
      "graph.y_axis.title_text": "Store revenue",
      "graph.y_axis.unpin_from_zero": true,
      series_settings: { revenue: LEAD },
      "boxplot.points_mode": "outliers",
    });
  });
});

describe("Metabase table settings", () => {
  it("shows the named columns in order and hides the rest", () => {
    expect(tableColumns(["name", "revenue"], ["city"])).toEqual([
      { name: "name", enabled: true },
      { name: "revenue", enabled: true },
      { name: "city", enabled: false },
    ]);
  });

  it("formats money with its symbol in every cell", () => {
    expect(moneyColumns(["amount"], "EUR")).toEqual({
      '["name","amount"]': {
        number_style: "currency",
        currency: "EUR",
        currency_style: "symbol",
        currency_in_header: false,
      },
    });
  });
});
