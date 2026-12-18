import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  AppShell,
  PageHeader,
  Panel,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

describe("AppShell", () => {
  it("names the page for a screen reader when it drops the bar", () => {
    render(
      <AppShell name="Refund desk" bar={false}>
        <p>Body</p>
      </AppShell>,
    );
    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Refund desk" })).toBeInTheDocument();
  });

  it("narrows the bar with the content, so a one-column page lines up under its bar", () => {
    render(
      <AppShell name="Stock counts" width="narrow">
        <p>Body</p>
      </AppShell>,
    );
    const bar = screen.getByText("Stock counts").closest("header")?.firstElementChild;
    expect(bar).toHaveClass("max-w-4xl");
    expect(screen.getByRole("main")).toHaveClass("max-w-4xl");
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

  it("keeps a flush panel's head inset as a default panel's, so only its body meets the card's edge", () => {
    const inset = ["px-3.5", "pt-3.5", "sm:px-5", "sm:pt-[18px]"];
    render(
      <>
        <Panel title="Stores">Rows</Panel>
        <Panel title="Waiting for a decision" padding="flush">
          <ul aria-label="Queue" />
        </Panel>
      </>,
    );
    const defaultCard = screen
      .getByRole("heading", { name: "Stores" })
      .closest("[data-slot='card']");
    const flushHead = screen.getByRole("heading", { name: "Waiting for a decision" }).parentElement;
    const flushCard = flushHead?.closest("[data-slot='card']");
    expect(defaultCard).toHaveClass(...inset);
    expect(flushHead).toHaveClass(...inset);
    expect(flushCard).toHaveClass("p-0");
    expect(flushCard).not.toHaveClass(...inset);
    expect(screen.getByRole("list", { name: "Queue" }).parentElement).toBe(flushCard);
  });

  it("sizes a panel to its content beside a taller card, and lets a chart that is its own child fill it", () => {
    render(<Panel title="Last flagged">One flag</Panel>);
    const card = screen
      .getByRole("heading", { name: "Last flagged" })
      .closest("[data-slot='card']");
    expect(card).toHaveClass("h-fit", "has-[>[data-metabase]]:h-auto");
  });
});
