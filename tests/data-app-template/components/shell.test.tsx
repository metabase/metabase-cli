import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  AppShell,
  PageHeader,
  Panel,
  Section,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

describe("AppShell", () => {
  it("draws the app's name in the top bar and the period alone on its right", () => {
    render(
      <AppShell name="Shop health" period={<button type="button">Apr 2026</button>}>
        <p>Body</p>
      </AppShell>,
    );
    expect(screen.getByRole("banner")).toHaveTextContent("Shop healthApr 2026");
    expect(screen.getByRole("main")).toHaveTextContent("Body");
  });

  it("names the page for a screen reader when it drops the bar", () => {
    render(
      <AppShell name="Refund desk" bar={false}>
        <p>Body</p>
      </AppShell>,
    );
    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Refund desk" })).toBeInTheDocument();
  });

  it("hands its panels the app's elevation", () => {
    const { container } = render(
      <AppShell name="Desk" elevation="hairline">
        <Panel>Record</Panel>
      </AppShell>,
    );
    expect(container.querySelector("[data-elevation]")).toHaveAttribute(
      "data-elevation",
      "hairline",
    );
  });
});

describe("PageHeader", () => {
  it("announces the sentence once its queries answer", () => {
    render(<PageHeader title="How the shops are doing" sentence="Figures for April 2026." />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("How the shops are doing");
    expect(screen.getByText("Figures for April 2026.").parentElement).toHaveAttribute(
      "aria-live",
      "polite",
    );
  });

  it("holds the sentence's line with a skeleton while it loads", () => {
    const { container } = render(<PageHeader title="Shops" sentence={null} />);
    expect(container.querySelector('[data-slot="skeleton"]')).toBeInTheDocument();
  });
});

describe("Section", () => {
  it("names its region after the subject it holds", () => {
    render(
      <Section title="Regions" note="Last 12 months">
        <Panel title="Revenue by region">Chart</Panel>
      </Section>,
    );
    const region = screen.getByRole("region", { name: "Regions" });
    expect(region).toHaveTextContent("RegionsLast 12 monthsRevenue by regionChart");
  });
});

describe("Panel", () => {
  it("puts a control in the caption's place", () => {
    render(
      <Panel title="Stores" caption="Top 10" control={<button type="button">Lowest</button>}>
        Rows
      </Panel>,
    );
    expect(screen.queryByText("Top 10")).toBeNull();
    expect(screen.getByRole("button", { name: "Lowest" })).toBeInTheDocument();
  });

  it("draws flat inside another panel, so a page never shows a card in a card", () => {
    const { container } = render(
      <Panel title="Order #10512">
        <Panel title="Spend by month">Chart</Panel>
      </Panel>,
    );
    expect({
      cards: container.querySelectorAll("[data-slot='card']").length,
      titles: screen.getAllByRole("heading").map((heading) => heading.textContent),
    }).toEqual({ cards: 1, titles: ["Order #10512", "Spend by month"] });
  });
});
