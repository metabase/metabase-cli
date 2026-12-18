import type { PageHelpers } from "./page";
import type { RenderRule } from "./rule";

const FIRST_SCREEN_FIGURES_MIN = 3;
const FIRST_SCREEN_ROWS_MIN = 2;

// Runs in the page. A chip or a pressed button picks as a select does; a plain button acts. A
// step's number ("1. Your store") and a choice's ("7 days") are no figure.
export function firstScreenFacts(page: PageHelpers) {
  const STEP = /^\s*\d+[.)]\s/;
  const onFirstScreen = (el: Element) =>
    page.isShown(el) && el.getBoundingClientRect().top + window.scrollY < window.innerHeight;
  const firstScreen = {
    controls: [
      ...document.querySelectorAll(
        "#root input, #root select, #root textarea, #root [role='combobox'], #root [role='radio'], #root [role='tab'], #root button[aria-pressed]",
      ),
    ].filter((el) => !page.inMetabase(el) && onFirstScreen(el)).length,
    charts: page.chartRoots().filter(onFirstScreen).length,
    rows: [...document.querySelectorAll("#root tbody tr, #root [role='row']")].filter(onFirstScreen)
      .length,
    figures: [...document.querySelectorAll("#root *")].filter((el) => {
      const text = page.ownText(el);
      return (
        /\d/.test(text) &&
        !STEP.test(text) &&
        el.closest(
          "input, select, textarea, option, svg, button, label, [role='radio'], [role='tab']",
        ) === null &&
        onFirstScreen(el)
      );
    }).length,
  };
  return { firstScreen };
}

// On a phone a form may lead with its fields; a desktop's first screen has room for data too.
export const emptyStart: RenderRule<"empty-start"> = {
  name: "empty-start",
  fix: "open on what the task works from before any pick: the likeliest choice made, what needs attention across everything (the lowest, the oldest, the most at risk), the tool's own recent entries, or a preview of the result. Never rows or a chart the task doesn't use, such as the newest sign-ups or a count of every member by tier, put there to fill the screen",
  check: ({ view, firstScreen: { controls, charts, rows, figures } }) =>
    view === "desktop" &&
    controls > 0 &&
    charts === 0 &&
    rows < FIRST_SCREEN_ROWS_MIN &&
    figures < FIRST_SCREEN_FIGURES_MIN
      ? [
          `The first screen holds ${controls === 1 ? "a control" : `${controls} controls`} and no data until something is picked.`,
        ]
      : [],
};
