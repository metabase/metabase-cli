import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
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
  it("hands the chart the size's height and names the region with its description", () => {
    render(
      <ChartCard
        title="Net revenue by month"
        caption="Apr 2026: $167,393"
        size="pair"
        description="Revenue rose every month from January to April."
      >
        {({ height }) => <p>Chart {height}px</p>}
      </ChartCard>,
    );
    const region = screen.getByRole("region", { name: "Net revenue by month" });
    expect(region).toHaveAccessibleDescription("Revenue rose every month from January to April.");
    expect(screen.getByText("Chart 280px")).toBeInTheDocument();
    expect(screen.getByText("Apr 2026: $167,393")).toBeInTheDocument();
  });
});
