import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  Chart,
  ChartCard,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";
import { cardForWidth } from "../../../packages/cli/skill-data/data-app/template/src/components/app/chart-card";
import { moneyColumns } from "../../../packages/cli/skill-data/data-app/template/src/kit/charts";
import { tokens } from "../../../packages/cli/skill-data/data-app/template/src/kit/tokens";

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
    const region = screen.getByRole("region", { name: "Net revenue by month" });
    const card = region.querySelector("[data-slot='card']");
    const wrapper = screen.getByText("Chart").parentElement;
    expect(region).toHaveClass("flex");
    expect(card).toHaveClass("flex", "flex-col", "h-auto", "flex-1");
    expect(card).not.toHaveClass("h-fit");
    expect(wrapper?.parentElement).toBe(card);
    expect(wrapper).toHaveClass("flex", "flex-1", "flex-col", "min-h-0");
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

  it("holds a chart still loading at its height", () => {
    const { container } = render(
      <Chart result={{ query: null, error: null, isLoading: true }} spec={spec} size="trend" />,
    );
    expect(container.firstElementChild).toHaveStyle({ height: "260px" });
  });

  it("takes its size's phone height on a phone", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ ...window.matchMedia(""), matches: true });
    render(
      <Chart
        result={{ query: null, error: new Error("400"), isLoading: false }}
        spec={spec}
        size="trend"
      />,
    );
    vi.restoreAllMocks();
    expect(screen.getByRole("alert").parentElement).toHaveStyle({ height: "220px" });
  });
});

describe("Chart's axes", () => {
  const query = { "lib/type": "mbql/query", stages: [] } as const;
  const result = { query, error: null, isLoading: false };
  const AXES_PROMPT = "Which fields do you want to use for the X and Y axes?";

  it("shows Metabase's prompt in place of a chart or a pie that doesn't name its axes", () => {
    const line = () => ({ query, visualization: "line" as const, visualizationSettings: {} });
    const pie = () => ({
      query,
      visualization: "pie" as const,
      visualizationSettings: { "pie.metric": "count" },
    });
    const { container } = render(<Chart result={result} spec={line} size="trend" />);
    render(<Chart result={result} spec={pie} size="trend" />);
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
      AXES_PROMPT,
      AXES_PROMPT,
    ]);
    expect(container.querySelector("[data-metabase]")).toBeNull();
  });

  it("shows the prompt on a phone for a pie that doesn't name its axes, drawn as a row chart there", () => {
    const pie = () => ({
      query,
      visualization: "pie" as const,
      visualizationSettings: { "pie.metric": "count" },
    });
    vi.spyOn(window, "matchMedia").mockReturnValue({ ...window.matchMedia(""), matches: true });
    render(<Chart result={result} spec={pie} size="trend" />);
    vi.restoreAllMocks();
    expect(screen.getByRole("alert")).toHaveTextContent(AXES_PROMPT);
  });

  it("draws a chart that names its axes", () => {
    const line = () => ({
      query,
      visualization: "line" as const,
      visualizationSettings: { "graph.dimensions": ["month"], "graph.metrics": ["count"] },
    });
    const { container } = render(<Chart result={result} spec={line} size="trend" />);
    expect(screen.queryByText(AXES_PROMPT)).toBeNull();
    expect(container.querySelector("[data-metabase]")).not.toBeNull();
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

  it("draws a pie's question as a row chart of the same columns in the measure's color on a phone, and leaves it a pie on a desktop", () => {
    expect(cardForWidth(pie, true)).toEqual({
      query: null,
      visualization: "row",
      visualizationSettings: {
        "graph.dimensions": ["category"],
        "graph.metrics": ["count"],
        series_settings: { count: { color: tokens.accent, color_name: "accent0" } },
      },
    });
    expect(cardForWidth(pie, false)).toBe(pie);
  });

  it("keeps a pie's money format on the row chart it draws on a phone", () => {
    const moneyPie = {
      query: null,
      visualization: "pie",
      visualizationSettings: {
        "pie.dimension": "category",
        "pie.metric": "revenue",
        column_settings: moneyColumns(["revenue"], "USD"),
      },
    } as const;
    expect(cardForWidth(moneyPie, true)).toEqual({
      query: null,
      visualization: "row",
      visualizationSettings: {
        "graph.dimensions": ["category"],
        "graph.metrics": ["revenue"],
        column_settings: {
          '["name","revenue"]': {
            number_style: "currency",
            currency: "USD",
            currency_style: "symbol",
            currency_in_header: false,
          },
        },
        series_settings: { revenue: { color: tokens.accent, color_name: "accent0" } },
      },
    });
  });
});
