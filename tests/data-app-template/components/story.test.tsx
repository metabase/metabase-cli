import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  Article,
  Chapter,
  Figure,
  Num,
  readingMinutes,
  readingPosition,
} from "../../../packages/cli/skill-data/data-app/template/src/components/app";

describe("readingPosition", () => {
  it("reads the last chapter whose top passed 30% of the viewport", () => {
    const tops = [
      ["one", -400],
      ["two", 200],
      ["three", 700],
    ] as const;
    expect(readingPosition(tops, -500, 3000, 1000)).toEqual({ current: "two", progress: 0.25 });
  });

  it("counts an article that fits the viewport as read", () => {
    expect(readingPosition([], 0, 800, 1000)).toEqual({ current: null, progress: 1 });
  });
});

describe("readingMinutes", () => {
  it("rounds the prose's words at 230 a minute, at least one", () => {
    expect([readingMinutes(40), readingMinutes(1380)]).toEqual([1, 6]);
  });
});

describe("Article", () => {
  it("lists every chapter in the rail and counts the prose outside figures", () => {
    render(
      <Article
        title="A year that peaked in March"
        standfirst="Sales rose."
        chapters={[{ id: "c1", label: "Spring" }]}
      >
        <Chapter id="c1" label="Spring" headline="March sold the most cups">
          <p>
            We sold <Num accent>12,400</Num> cups.
          </p>
          <Figure value="12,400" label="Cups sold" source="Orders" period="Mar 2026" />
        </Chapter>
      </Article>,
    );
    expect(screen.getByRole("navigation", { name: "Contents" })).toHaveTextContent("01Spring");
    expect(screen.getByRole("region", { name: "March sold the most cups" })).toBeInTheDocument();
    expect(screen.getByText("Long read · 1 min")).toBeInTheDocument();
  });
});

describe("Figure", () => {
  it("never shows a number without its label, source and period", () => {
    render(
      <Figure
        value="$1.2M"
        label="Net revenue"
        note="the best year yet"
        source="Orders"
        period="2025"
      />,
    );
    expect(screen.getByRole("figure")).toHaveTextContent(
      "$1.2MNet revenuethe best year yetOrders2025",
    );
  });
});
