import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  Chart,
  ChartCard,
  chartHeight,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

describe("chartHeight", () => {
  it("sets a trend's height by the screen", () => {
    expect([chartHeight("trend", false), chartHeight("trend", true)]).toEqual([260, 220]);
  });

  it("makes a Metabase table as tall as its header and rows", () => {
    expect(chartHeight({ tableRows: 10 }, false)).toBe(400);
  });
});

describe("ChartCard", () => {
  it("captions its chart and names the region with its description", () => {
    render(
      <ChartCard
        title="Net revenue by month"
        caption="Apr 2026: $167,393"
        summary="Up every month since January."
        description="Revenue rose every month from January to April."
      >
        <p>Chart</p>
      </ChartCard>,
    );
    const region = screen.getByRole("region", { name: "Net revenue by month" });
    expect(region).toHaveAccessibleDescription("Revenue rose every month from January to April.");
    expect(region).toHaveTextContent(
      "Net revenue by monthApr 2026: $167,393Revenue rose every month from January to April.Up every month since January.Chart",
    );
  });
});

const spec = vi.fn();

describe("Chart", () => {
  it("holds its size's height with a skeleton while the query loads", () => {
    const { container } = render(
      <Chart result={{ query: null, error: null, isLoading: true }} spec={spec} size="pair" />,
    );
    const skeleton = container.querySelector('[data-slot="skeleton"]');
    expect(skeleton).toHaveStyle({ height: "280px" });
    expect(spec).not.toHaveBeenCalled();
  });

  it("says the chart didn't load at its height", () => {
    render(
      <Chart
        result={{ query: null, error: new Error("400"), isLoading: false }}
        spec={spec}
        size="trend"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This chart didn’t load. Reload the page to try again.",
    );
    expect(screen.getByRole("alert").parentElement).toHaveStyle({ height: "260px" });
  });
});
