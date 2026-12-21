import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

export function overflowFacts(page: PageHelpers) {
  // A phone zooms out to fit a page wider than its screen, so `innerWidth` grows with the page.
  const viewportWidth = document.documentElement.clientWidth;
  const past = [...document.body.querySelectorAll("*")].filter((el) => {
    if (
      page.inFrame(el) ||
      (el.parentElement !== null && el.parentElement.closest("svg") !== null)
    ) {
      return false;
    }
    if (el.getBoundingClientRect().right <= viewportWidth + 1 || !page.isShown(el)) {
      return false;
    }
    // An ancestor that clips or scrolls holds what runs past its own edge: a truncated label's
    // inline text keeps its full width, though nothing past the ellipsis is painted.
    for (let at: Element | null = el; at !== null && at !== document.body; at = at.parentElement) {
      if (page.scrollsOrFixed(at) || (at !== el && getComputedStyle(at).overflowX !== "visible")) {
        return false;
      }
    }
    return true;
  });
  const overflowing = past
    .filter((el) => !past.some((other) => other !== el && el.contains(other)))
    .map(page.textOf);
  return { viewportWidth, pageWidth: document.documentElement.scrollWidth, overflowing };
}

export const overflow: RenderRule<"overflow"> = {
  name: "overflow",
  fix: "give the element's grid or flex parent `min-width: 0`, size it with fr, %, `minmax(0, …)` or max-width rather than a fixed width, let its prose wrap, or scroll a wide table inside its own region with `overflow-x: auto`",
  check: ({ pageWidth, viewportWidth, overflowing }) => {
    const at = overflowing.slice(0, 3).map(quoted).join(", ");
    if (pageWidth > viewportWidth + 1) {
      const what = overflowing.length > 0 ? `, at ${at}` : "";
      return [`The page is ${pageWidth}px wide in a ${viewportWidth}px viewport${what}.`];
    }
    return overflowing.length > 0 ? [`Runs past the right edge: ${at}.`] : [];
  },
};
