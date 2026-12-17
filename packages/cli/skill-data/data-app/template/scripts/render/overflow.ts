import type { PageHelpers } from "./page";
import { quotedList } from "./rule";
import type { RenderRule } from "./rule";

// Runs in the page: its width, and the text of elements outside a horizontal scroll area whose
// right edge passes the viewport's.
export function overflowFacts(page: PageHelpers) {
  // A phone zooms out to fit a page wider than its screen, so `innerWidth` grows with the page.
  const viewportWidth = document.documentElement.clientWidth;
  const past = [...document.body.querySelectorAll("*")].filter((el) => {
    if (page.inFrame(el) || (el.parentElement?.closest("svg") ?? null) !== null) {
      return false;
    }
    if (el.getBoundingClientRect().right <= viewportWidth + 1 || !page.isShown(el)) {
      return false;
    }
    for (let at: Element | null = el; at !== null && at !== document.body; at = at.parentElement) {
      if (page.scrollsOrFixed(at)) {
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
    const at = quotedList(overflowing, 3);
    if (pageWidth > viewportWidth + 1) {
      const what = overflowing.length > 0 ? `, at ${at}` : "";
      return [`The page is ${pageWidth}px wide in a ${viewportWidth}px viewport${what}.`];
    }
    return overflowing.length > 0 ? [`Runs past the right edge: ${at}.`] : [];
  },
};
