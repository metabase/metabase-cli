import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  Chart,
  ChartCard,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";
import { cardForWidth } from "../../../packages/cli/skill-data/data-app/template/src/components/app/chart-card";

describe("ChartCard", () => {
  it("names its region for a screen reader and describes it with its description", () => {
    render(
      <ChartCard
        title="Net revenue by month"
        description="Revenue rose every month from January to April."
      >
        <p>Chart</p>
      </ChartCard>,
    );
    const region = screen.getByRole("region", { name: "Net revenue by month" });
    expect(region).toHaveAccessibleDescription("Revenue rose every month from January to April.");
  });

  it("stretches its card to a taller neighbour, where its chart grows to fill it", () => {
    render(
      <ChartCard title="Net revenue by month">
        <p>Chart</p>
      </ChartCard>,
    );
    const card = screen
      .getByRole("heading", { name: "Net revenue by month" })
      .closest("[data-slot='card']");
    expect(card).toHaveClass("h-auto", "flex-1");
    expect(card).not.toHaveClass("h-fit");
  });
});

const spec = vi.fn();

describe("Chart", () => {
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

describe("cardForWidth", () => {
  const pie = {
    query: null,
    visualization: "pie",
    visualizationSettings: {
      "pie.dimension": "category",
      "pie.metric": "count",
      "pie.show_legend": false,
    },
  } as const;

  it("draws a pie's question as a row chart of the same columns on a phone, and leaves it a pie on a desktop", () => {
    expect(cardForWidth(pie, true)).toEqual({
      query: null,
      visualization: "row",
      visualizationSettings: { "graph.dimensions": ["category"], "graph.metrics": ["count"] },
    });
    expect(cardForWidth(pie, false)).toBe(pie);
  });
});
