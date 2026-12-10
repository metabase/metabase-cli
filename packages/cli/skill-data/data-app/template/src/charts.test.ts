import { describe, expect, it } from "vitest";

import { chartSettings } from "./charts";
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
});
