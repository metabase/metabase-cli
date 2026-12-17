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
import { look } from "../../../packages/cli/skill-data/data-app/template/src/look";
import {
  familyPalette,
  rootTokenStyle,
  storyStyle,
  tokens,
} from "../../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import type { ViewFacts } from "../../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import { checkRender } from "../../../packages/cli/skill-data/data-app/template/scripts/render-rules";
import { parseHex } from "../../../packages/cli/skill-data/data-app/template/scripts/render/charts";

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

type TextPair = ViewFacts["textPairs"][number];

// The story variable a text class reads (`text-[var(--story-ink)]`), and the one a tint mixes in
// with its share (`bg-[color-mix(in_srgb,var(--story-ink)_10%,transparent)]`).
const STORY_TEXT = /(?:^|\s)text-\[var\((--story-[a-z-]+)\)\]/;
const STORY_TINT =
  /(?:^|\s)bg-\[color-mix\(in_srgb,var\((--story-[a-z-]+)\)_(\d+)%,transparent\)\]/;

function nearestClass(element: Element, pattern: RegExp): RegExpExecArray | null {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const match = pattern.exec(at.getAttribute("class") ?? "");
    if (match !== null) {
      return match;
    }
  }
  return null;
}

function storyVariable(style: object, name: string): string {
  const value = Object.entries(style).find(([key]) => key === name)?.[1];
  if (typeof value !== "string") {
    throw new Error(`The style sets no ${name}.`);
  }
  return value;
}

// `share` of `top` over `under`, rounded as check:render composites a translucent fill.
function composite(top: string, under: string, share: number): string {
  const [color, ground] = [parseHex(top), parseHex(under)];
  if (color === null || ground === null) {
    throw new Error(`${top} or ${under} isn't #rrggbb.`);
  }
  const channels = ground.map((channel, at) =>
    Math.round(color[at] * share + channel * (1 - share)),
  );
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

// The figure's source as check:render reads it on a ground: its text color and the fill under it,
// from the story variables its classes read.
function sourcePair(label: string, ground: string, style: object): TextPair {
  const { getByText, unmount } = render(
    <Figure value="12,400" label="Cups sold" source="Orders" period="Mar 2026" />,
  );
  const source = getByText("Orders");
  const text = nearestClass(source, STORY_TEXT);
  const tint = nearestClass(source, STORY_TINT);
  unmount();
  if (text === null) {
    throw new Error("The source takes no story text color.");
  }
  const background =
    tint === null
      ? ground
      : composite(storyVariable(style, tint[1]), ground, Number(tint[2]) / 100);
  return { label, color: storyVariable(style, text[1]).toLowerCase(), background, large: false };
}

function page(textPairs: TextPair[]): ViewFacts {
  return {
    view: "desktop",
    viewportWidth: 1440,
    pageWidth: 1440,
    overflowing: [],
    charts: [],
    errorText: "",
    loading: 0,
    metabaseTables: [],
    firstScreen: { controls: 0, charts: 0, rows: 0, figures: 0 },
    periodNamed: null,
    windows: [],
    textPairs,
  };
}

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

  it("passes check:render's contrast floor with its source on the page and on every ground of every story family", () => {
    const grounds = Object.keys(look.families).flatMap((family) => {
      const palette = familyPalette(family, look);
      return [
        ["paper", palette.paper] as const,
        ...palette.ramp.map((surface, step) => [`ramp ${step}`, surface] as const),
        ["deep", palette.deep] as const,
      ].map(([name, surface]) =>
        sourcePair(`${family} ${name}`, surface.ground.toLowerCase(), {
          ...rootTokenStyle,
          ...storyStyle(surface),
        }),
      );
    });
    const textPairs = [
      sourcePair("page", tokens.storyPaper.toLowerCase(), rootTokenStyle),
      ...grounds,
    ];
    const settings = { tokens, stories: [], brand: [], playbook: null };
    expect(checkRender([page(textPairs)], settings).map((finding) => finding.message)).toEqual([]);
  });
});
