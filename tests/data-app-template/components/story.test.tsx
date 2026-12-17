import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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

  it("reads the last chapter once the article's end is in view, though its top never reaches the read line", () => {
    const tops = [
      ["hotels", -1900],
      ["prices", -800],
      ["plans", 563],
    ] as const;
    expect(readingPosition(tops, -2700, 3600, 900)).toEqual({ current: "plans", progress: 1 });
  });
});

describe("readingMinutes", () => {
  it("rounds the prose's words at 230 a minute, at least one", () => {
    expect([readingMinutes(40), readingMinutes(1380)]).toEqual([1, 6]);
  });
});

const SPRING = [{ id: "c1", label: "Spring" }];

describe("Article", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("lists every chapter in the rail and counts the prose outside figures", () => {
    render(
      <Article title="A year that peaked in March" standfirst="Sales rose." chapters={SPRING}>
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

  it("recounts the reading time when prose arrives after the first render, before any scroll", () => {
    const resizes: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resizes.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    const article = (prose: string) => (
      <Article title="A year that peaked in March" standfirst="Sales rose." chapters={SPRING}>
        <Chapter id="c1" label="Spring" headline="March sold the most cups">
          <p>{prose}</p>
        </Chapter>
      </Article>
    );
    const { rerender } = render(article("Loading."));
    rerender(article("cups ".repeat(2300)));
    act(() => {
      for (const resize of resizes) {
        resize();
      }
    });
    expect(screen.getByText("Long read · 10 min")).toBeInTheDocument();
  });

  it("jumps to a chapter at once when the reader asks for reduced motion", () => {
    const reduce = "(prefers-reduced-motion: reduce)";
    vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: query === reduce,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    const scrollIntoView = vi.fn();
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    });
    render(
      <Article title="A year that peaked in March" standfirst="Sales rose." chapters={SPRING}>
        <Chapter id="c1" label="Spring" headline="March sold the most cups">
          <p>We sold cups.</p>
        </Chapter>
      </Article>,
    );
    fireEvent.click(screen.getByRole("button", { name: "01Spring" }));
    expect(scrollIntoView.mock.calls).toEqual([[{ block: "start", behavior: "auto" }]]);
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
