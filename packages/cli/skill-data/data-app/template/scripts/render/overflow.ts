import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

export function overflowFacts(page: PageHelpers) {
  // A phone zooms out to fit a page wider than its screen, so `innerWidth` grows with the page.
  const viewportWidth = document.documentElement.clientWidth;
  const SLACK = 1;
  const pastRight = (el: Element) => el.getBoundingClientRect().right > viewportWidth + SLACK;
  // Nothing scrolls to what lies left of the page's start, so the page doesn't widen for it.
  const pastLeft = (el: Element) => el.getBoundingClientRect().left < -SLACK;
  const past = [...document.body.querySelectorAll("*")].filter((el) => {
    if (
      page.inFrame(el) ||
      (el.parentElement !== null && el.parentElement.closest("svg") !== null)
    ) {
      return false;
    }
    if ((!pastRight(el) && !pastLeft(el)) || !page.isShown(el)) {
      return false;
    }
    // An ancestor that clips holds what runs past its own edge: a truncated label's inline text
    // keeps its full width, though nothing past the ellipsis is painted.
    for (let at: Element | null = el; at !== null && at !== document.body; at = at.parentElement) {
      const { overflowX } = getComputedStyle(at);
      const clips = at !== el && (overflowX === "hidden" || overflowX === "clip");
      if (clips || page.scrollsOrFixed(at)) {
        return false;
      }
    }
    return true;
  });
  const outermost = past.filter((el) => !past.some((other) => other !== el && el.contains(other)));
  return {
    viewportWidth,
    pageWidth: document.documentElement.scrollWidth,
    overflowing: outermost.filter(pastRight).map(page.textOf),
    cutLeft: outermost.filter(pastLeft).map(page.textOf),
  };
}

function listed(texts: string[]): string {
  return texts.slice(0, 3).map(quoted).join(", ");
}

export const overflow: RenderRule<"overflow"> = {
  name: "overflow",
  fix: "give the element's grid or flex parent `min-width: 0`, size it with fr, %, `minmax(0, …)` or max-width rather than a fixed width, let its prose and its rows wrap, or scroll a wide table inside its own region with `overflow-x: auto`",
  check: ({ pageWidth, viewportWidth, overflowing, cutLeft }) => {
    const left =
      cutLeft.length > 0
        ? [`Runs past the left edge, where no scroll reaches: ${listed(cutLeft)}.`]
        : [];
    if (pageWidth > viewportWidth + 1) {
      const what = overflowing.length > 0 ? `, at ${listed(overflowing)}` : "";
      return [`The page is ${pageWidth}px wide in a ${viewportWidth}px viewport${what}.`, ...left];
    }
    const right =
      overflowing.length > 0 ? [`Runs past the right edge: ${listed(overflowing)}.`] : [];
    return [...right, ...left];
  },
};
