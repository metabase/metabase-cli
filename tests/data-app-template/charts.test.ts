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

const ACCENT = { color: tokens.accent, color_name: "accent0" };
const MONEY = { number_style: "currency", currency: "USD", currency_style: "symbol" };

function plain(measure: string) {
  return {
    "graph.dimensions": ["x"],
    "graph.metrics": [measure],
    "graph.x_axis.title_text": "",
    "graph.y_axis.title_text": "",
    "graph.x_axis.axis_enabled": true,
    series_settings: { [measure]: ACCENT },
  };
}

const teal = storyPalette("teal");

describe("chartSettings", () => {
  it("titles the axes in words, gives the measure the look's accent, and compacts only a date axis", () => {
    expect([
      chartSettings({
        measure: "sum",
        dimensions: ["month"],
        xTitle: "",
        yTitle: "Net revenue",
        dates: true,
      }),
      chartSettings({ measure: "count", dimensions: ["store"], xTitle: "Store", yTitle: "Orders" }),
    ]).toEqual([
      {
        "graph.dimensions": ["month"],
        "graph.metrics": ["sum"],
        "graph.x_axis.title_text": "",
        "graph.y_axis.title_text": "Net revenue",
        "graph.x_axis.axis_enabled": "compact",
        series_settings: { sum: ACCENT },
      },
      {
        "graph.dimensions": ["store"],
        "graph.metrics": ["count"],
        "graph.x_axis.title_text": "Store",
        "graph.y_axis.title_text": "Orders",
        "graph.x_axis.axis_enabled": true,
        series_settings: { count: ACCENT },
      },
    ]);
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
      claims: ACCENT,
      approved: { color: tokens.charts[0] },
      pending: { color: tokens.charts[1] },
      lime: { color: tokens.hues.green },
    });
  });

  it("undoes Metabase's axis defaults: fits a trend, draws a fixed scale whole, labels each bar", () => {
    const none = { dimensions: ["x"], xTitle: "", yTitle: "" };
    expect([
      chartSettings({ measure: "m", ...none, fitted: true }),
      chartSettings({ measure: "m", ...none, scale: [1, 5] }),
      chartSettings({ measure: "m", ...none, labelled: true }),
    ]).toEqual([
      { ...plain("m"), "graph.y_axis.unpin_from_zero": true },
      {
        ...plain("m"),
        "graph.y_axis.auto_range": false,
        "graph.y_axis.min": 1,
        "graph.y_axis.max": 5,
      },
      {
        ...plain("m"),
        "graph.y_axis.axis_enabled": false,
        "graph.label_value_frequency": "all",
        "graph.show_values": true,
      },
    ]);
  });

  it("formats money with Metabase's decimals unless asked for whole units, names hours, and pins its columns", () => {
    const none = { dimensions: ["x"], xTitle: "", yTitle: "" };
    expect([
      chartSettings({ measure: "avg", ...none, currency: "USD" }),
      chartSettings({
        measure: "revenue",
        ...none,
        currency: "USD",
        wholeUnits: true,
        hourOfDay: "hour",
        dimensions: ["hour"],
      }),
    ]).toEqual([
      { ...plain("avg"), column_settings: { '["name","avg"]': MONEY } },
      {
        ...plain("revenue"),
        "graph.dimensions": ["hour"],
        "graph.metrics": ["revenue"],
        column_settings: {
          '["name","revenue"]': { ...MONEY, decimals: 0 },
          '["name","hour"]': { time_style: "h A" },
        },
      },
    ]);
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
  it("hands out the colors in order, starting over past the last", () => {
    expect(valueColors(["approved", "pending", "rejected"], ["#111111", "#222222"])).toEqual({
      approved: "#111111",
      pending: "#222222",
      rejected: "#111111",
    });
  });
});

describe("breakoutColors", () => {
  const violet = deriveTokens(lookFromInstance(readInstanceLook("none"), "#7C3AED"));

  it("fills a breakout the requested color's shades hold, and gives lines and a longer one the chart series", () => {
    expect([
      breakoutColors(4, "fill", violet),
      breakoutColors(5, "fill", violet),
      breakoutColors(4, "line", violet),
    ]).toEqual([["#7C3AED", "#5513C6", "#9D6BF2", "#2F007F"], violet.charts, violet.charts]);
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
  it("puts one measure on each axis, titles both, sizes the dots and formats each money axis", () => {
    expect(
      scatterSettings({
        x: "spend",
        y: "avg_order",
        xTitle: "Spend",
        yTitle: "Average order",
        size: "revenue",
        currency: { x: "USD", y: "USD" },
        wholeUnits: { x: true },
      }),
    ).toEqual({
      "graph.x_axis.title_text": "Spend",
      "graph.y_axis.title_text": "Average order",
      "scatter.bubble": "revenue",
      column_settings: {
        '["name","spend"]': { ...MONEY, decimals: 0 },
        '["name","avg_order"]': MONEY,
      },
      "graph.dimensions": ["spend"],
      "graph.metrics": ["avg_order"],
      series_settings: { avg_order: { color: tokens.accentLine } },
    });
  });
});

describe("boxplotSettings", () => {
  it("titles the axes, fits the spread, gives the boxes the look's accent and draws only the outliers", () => {
    expect(boxplotSettings({ measure: "revenue", xTitle: "", yTitle: "Store revenue" })).toEqual({
      "graph.x_axis.title_text": "",
      "graph.y_axis.title_text": "Store revenue",
      "graph.y_axis.unpin_from_zero": true,
      series_settings: { revenue: ACCENT },
      "boxplot.points_mode": "outliers",
    });
  });
});

describe("Metabase table settings", () => {
  it("shows the named columns in order and formats money with its symbol in every cell", () => {
    expect([tableColumns(["name", "revenue"], ["city"]), moneyColumns(["amount"], "EUR")]).toEqual([
      [
        { name: "name", enabled: true },
        { name: "revenue", enabled: true },
        { name: "city", enabled: false },
      ],
      {
        '["name","amount"]': {
          number_style: "currency",
          currency: "EUR",
          currency_style: "symbol",
          currency_in_header: false,
        },
      },
    ]);
  });
});
