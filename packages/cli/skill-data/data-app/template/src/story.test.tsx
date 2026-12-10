import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  Card,
  Chapter,
  Figure,
  LongRead,
  Slide,
  Slides,
  StoryCards,
  activeSection,
  clockBars,
  keyAction,
  pointerAction,
  readProgress,
  proseText,
  readingMinutes,
  stepDeck,
} from "./story";

describe("stepDeck", () => {
  it("moves one card at a time and stops at either end", () => {
    expect([
      stepDeck(0, "next", 3),
      stepDeck(2, "next", 3),
      stepDeck(1, "previous", 3),
      stepDeck(0, "previous", 3),
      stepDeck(1, "first", 3),
      stepDeck(0, "last", 3),
    ]).toEqual([1, 2, 0, 0, 0, 2]);
  });
});

describe("keyAction", () => {
  it("maps the arrow, page and space keys to a step, and ignores the rest", () => {
    expect(["ArrowRight", "ArrowLeft", "PageDown", " ", "Home", "End", "a"].map(keyAction)).toEqual(
      ["next", "previous", "next", "next", "first", "last", null],
    );
  });
});

describe("pointerAction", () => {
  it("follows a swipe: pulling left goes on, pulling right goes back", () => {
    expect([pointerAction(300, 200, 0, 400), pointerAction(100, 200, 0, 400)]).toEqual([
      "next",
      "previous",
    ]);
  });

  it("goes back on a tap in the first third and on anywhere else", () => {
    expect([pointerAction(150, 152, 100, 300), pointerAction(250, 250, 100, 300)]).toEqual([
      "previous",
      "next",
    ]);
  });
});

describe("StoryCards", () => {
  function renderCards() {
    render(
      <StoryCards title="Your 2025 in boba">
        <Card headline="41,200 cups" />
        <Card headline="Mostly at 3 pm" />
        <Card headline="On repeat" />
      </StoryCards>,
    );
  }

  it("shows the first card and hides the others from assistive tech", () => {
    renderCards();
    expect(screen.getByText("Card 1 of 3")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "41,200 cups" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Mostly at 3 pm" })).not.toBeInTheDocument();
  });

  it("moves with the arrow keys and the buttons, and stops at the last card", async () => {
    renderCards();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("heading", { name: "Mostly at 3 pm" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next card" }));
    expect(screen.getByText("Card 3 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next card" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await userEvent.keyboard("{Home}");
    expect(screen.getByText("Card 1 of 3")).toBeInTheDocument();
  });
});

describe("Slides", () => {
  function renderSlides() {
    render(
      <Slides title="Q3 board review">
        <Slide headline="Net revenue grew 12%" notes="Lead with revenue." />
        <Slide headline="Returning customers led" notes="Then customers." />
      </Slides>,
    );
  }

  it("shows one slide with its counter and speaker notes", () => {
    renderSlides();
    expect(screen.getByRole("article", { name: "Slide 1 of 2" })).toHaveTextContent(
      "Net revenue grew 12%Q3 board review1",
    );
    expect(screen.getByRole("complementary", { name: "Speaker notes" })).toHaveTextContent(
      "Speaker notesLead with revenue.",
    );
  });

  it("goes to the next slide on the arrow key", async () => {
    renderSlides();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByText("Slide 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Returning customers led" })).toBeInTheDocument();
  });

  it("hides and shows the speaker notes", async () => {
    renderSlides();
    const toggle = screen.getByRole("button", { name: "Speaker notes" });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("Lead with revenue.")).not.toBeInTheDocument();
    await userEvent.click(toggle);
    expect(screen.getByText("Lead with revenue.")).toBeInTheDocument();
  });
});

describe("Figure", () => {
  it("captions a number with what it counts, its note, source and period", () => {
    render(
      <Figure
        value="41,200"
        label="cups sold"
        note="+14% on 2024"
        source="Orders · sum of cups"
        period="Jan 1 – Dec 31, 2025"
      />,
    );
    expect(screen.getByRole("figure")).toHaveTextContent(
      "41,200cups sold+14% on 2024Orders · sum of cupsJan 1 – Dec 31, 2025",
    );
  });

  it("keeps the caption while its number loads", () => {
    render(
      <Figure
        value={null}
        label="cups sold"
        note="+14% on 2024"
        source="Orders · sum of cups"
        period="Jan 1 – Dec 31, 2025"
      />,
    );
    expect(screen.getByRole("figure")).toHaveTextContent(
      "cups sold+14% on 2024Orders · sum of cupsJan 1 – Dec 31, 2025",
    );
  });
});

describe("activeSection", () => {
  it("is the last section whose top has passed the reading line", () => {
    expect([
      activeSection([40, 900, 1800], 200),
      activeSection([-700, 150, 1000], 200),
      activeSection([-2000, -1100, -200], 200),
    ]).toEqual([0, 1, 2]);
  });

  it("is the first section before the reader reaches any", () => {
    expect(activeSection([400, 1200], 200)).toBe(0);
  });
});

describe("readProgress", () => {
  it("is the share of the story scrolled past, from 0 to 1", () => {
    expect([
      readProgress(100, 3000, 1000),
      readProgress(-1000, 3000, 1000),
      readProgress(-2500, 3000, 1000),
      readProgress(0, 800, 1000),
    ]).toEqual([0, 0.5, 1, 1]);
  });
});

describe("proseText", () => {
  it("reads the story's words and leaves out what its figures draw", () => {
    const root = document.createElement("article");
    root.innerHTML =
      "<p>Taro leads.</p><figure><style>.axis{}</style><svg><text>Orders</text></svg><figcaption>By month</figcaption></figure><p>Then mango.</p>";
    expect(proseText(root)).toBe("Taro leads. Then mango.");
  });
});

describe("readingMinutes", () => {
  it("counts words at a reading pace, a minute at least", () => {
    expect([readingMinutes("A short line."), readingMinutes("word ".repeat(1150))]).toEqual([1, 5]);
  });
});

describe("clockBars", () => {
  it("draws every hour, an hour with no row as empty, and marks the busiest", () => {
    const bars = clockBars([
      { hour: 6, value: 50 },
      { hour: 15, value: 200 },
    ]);
    expect(bars).toHaveLength(24);
    expect([bars[0], bars[6], bars[15]]).toEqual([
      { hour: 0, angle: 0, length: 0, peak: false },
      { hour: 6, angle: 90, length: 0.25, peak: false },
      { hour: 15, angle: 225, length: 1, peak: true },
    ]);
  });
});

describe("story sections", () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    scrollIntoView.mockReset();
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("lists a long read's chapters in its contents rail", () => {
    render(
      <LongRead title="A year of boba">
        <Chapter label="The year" headline="We sold 41,200 cups">
          <p>Text</p>
        </Chapter>
        <Chapter label="The stores" headline="Downtown led every month">
          <p>Text</p>
        </Chapter>
      </LongRead>,
    );
    const contents = screen.getByRole("navigation", { name: "Contents" });
    expect(contents).toHaveTextContent("Contents01The year02The stores");
  });

  it("scrolls a chapter into view from the contents rail and marks it current", async () => {
    render(
      <LongRead title="A year of boba">
        <Chapter label="The year" headline="We sold 41,200 cups">
          <p>Text</p>
        </Chapter>
        <Chapter label="The stores" headline="Downtown led every month">
          <p>Text</p>
        </Chapter>
      </LongRead>,
    );
    await userEvent.click(screen.getByRole("button", { name: "02The stores" }));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(
      screen.getByRole("region", { name: "The stores" }),
    );
    expect(screen.getByRole("button", { name: "02The stores" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });
});
