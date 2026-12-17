import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// Runs in the page: the headline figures the app draws itself, each a number at the figure's size
// or larger, and every box that holds three or more of them in its own children: whether those
// children stack in one column, the widest of them and the box's width.
export function figureRowFacts(page: PageHelpers) {
  const FIGURE_PX = 24;
  const ROW_MIN = 3;
  const NOT_FIGURE = "svg, h1, h2, h3, input, select, textarea, option";
  const figureValues = [...document.querySelectorAll("#root *")].filter(
    (el) =>
      page.hasOwnText(el) &&
      /\d/.test(page.textOf(el)) &&
      el.closest(NOT_FIGURE) === null &&
      page.isOwn(el) &&
      Number.parseFloat(getComputedStyle(el).fontSize) >= FIGURE_PX,
  );
  const blocksOf = new Map<Element, Set<Element>>();
  for (const value of figureValues) {
    for (let child = value; child.parentElement !== null; child = child.parentElement) {
      const box = child.parentElement;
      if (box.id === "root") {
        break;
      }
      const blocks = blocksOf.get(box);
      if (blocks === undefined) {
        blocksOf.set(box, new Set([child]));
      } else {
        blocks.add(child);
      }
    }
  }
  const figureRows = [...blocksOf].flatMap(([box, blocks]) => {
    if (blocks.size < ROW_MIN) {
      return [];
    }
    const rects = [...blocks].map((block) => block.getBoundingClientRect());
    // One column: no two blocks share a line, each starting below the other or ending above it.
    const stacked = rects.every((rect, index) =>
      rects
        .slice(index + 1)
        .every((other) => other.top >= rect.bottom - 1 || rect.top >= other.bottom - 1),
    );
    return [
      {
        label: page.cardLabel(box),
        figures: blocks.size,
        stacked,
        widest: Math.round(Math.max(...rects.map((rect) => rect.width))),
        width: Math.round(box.getBoundingClientRect().width),
      },
    ];
  });
  return { figureRows };
}

// Headline figures stacked in one column narrower than this share of their box, on a desktop
// screen, sit in a strip down the middle of a row meant to hold them side by side.
const STACKED_SHARE_MAX = 0.5;

export const stackedFigures: RenderRule<"stacked-figures"> = {
  name: "stacked-figures",
  fix: "lay the figures out across the row: a `Card` is `flex flex-col`, so a `sm:flex` on it still stacks them; add `sm:flex-row`, or give the card a grid of columns at this width",
  check: ({ view, figureRows }) =>
    figureRows.flatMap((row) =>
      view === "desktop" && row.stacked && row.widest < row.width * STACKED_SHARE_MAX
        ? [
            `${quoted(row.label)} stacks ${row.figures} headline figures in one ${row.widest}px column of a ${row.width}px box.`,
          ]
        : [],
    ),
};
