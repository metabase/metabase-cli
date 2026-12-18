import type { ViewFacts } from "../page-facts";
import { errorsIn } from "./chart-error";
import type { PageHelpers } from "./page";
import type { RenderRule } from "./rule";

const FIRST_SCREEN_FIGURES_MIN = 3;
const FIRST_SCREEN_ROWS_MIN = 2;

// Runs in the page. A chip or a pressed button picks as a select does; a plain button acts. A
// figure leads its line, so a year in a heading or a count in help text is none.
export function firstScreenFacts(page: PageHelpers) {
  const onFirstScreen = (el: Element) =>
    page.isShown(el) && el.getBoundingClientRect().top + window.scrollY < window.innerHeight;
  // A picker is blank while it holds no value: a select on its empty option, a combobox's empty
  // input or its placeholder, or a group of chips none of which is checked or pressed.
  const CHIP = "[role='radio'], button[aria-pressed]";
  const chipGroups = [
    ...document.querySelectorAll("#root [role='radiogroup'], #root [role='group']"),
  ].filter((group) => group.querySelector(CHIP) !== null);
  const pickers = [
    ...document.querySelectorAll("#root select, #root [role='combobox']"),
    ...chipGroups,
  ].filter((el) => !page.inMetabase(el) && onFirstScreen(el));
  const blank = pickers.filter((el) => {
    if (el instanceof HTMLSelectElement || el instanceof HTMLInputElement) {
      return el.value === "";
    }
    if (chipGroups.includes(el)) {
      return el.querySelector("[aria-checked='true'], [aria-pressed='true']") === null;
    }
    return el.matches("[data-placeholder]") || el.querySelector("[data-placeholder]") !== null;
  });
  const firstScreen = {
    controls: [
      ...document.querySelectorAll(
        "#root input, #root select, #root textarea, #root [role='combobox'], #root [role='radio'], #root [role='tab'], #root button[aria-pressed]",
      ),
    ].filter((el) => !page.inMetabase(el) && onFirstScreen(el)).length,
    charts: page.chartRoots().filter(onFirstScreen).length,
    rows: [...document.querySelectorAll("#root tbody tr, #root [role='row']")].filter(onFirstScreen)
      .length,
    figures: [...document.querySelectorAll("#root *")].filter(
      (el) =>
        page.isQuantity(page.ownText(el)) &&
        el.closest(
          "input, select, textarea, option, svg, button, label, [role='radio'], [role='tab']",
        ) === null &&
        onFirstScreen(el),
    ).length,
    pickers: pickers.length,
    blankPickers: blank.length,
  };
  return { firstScreen };
}

function waitsForAPick({ view, errorText, firstScreen }: ViewFacts): boolean {
  const { controls, charts, rows, figures } = firstScreen;
  return (
    view === "desktop" &&
    errorsIn(errorText).length === 0 &&
    controls > 0 &&
    charts === 0 &&
    rows < FIRST_SCREEN_ROWS_MIN &&
    figures < FIRST_SCREEN_FIGURES_MIN
  );
}

// On a phone a form may lead with its fields; a desktop's first screen has room for data too. A page
// whose queries failed shows no data whatever is picked, and chart-error names it. A form opens with
// its likeliest choices made, so none of its pickers starts blank.
export const emptyStart: RenderRule<"empty-start"> = {
  name: "empty-start",
  fix: "open on what the task works from before any pick: the likeliest choice made, each picker filled from the data (a transfer opens with both stores picked), what needs attention across everything (the lowest, the oldest, the most at risk), the tool's own recent entries, or a preview of the result. Never rows or a chart the task doesn't use, such as the newest sign-ups or a count of every member by tier, put there to fill the screen",
  check: (facts, { playbook }) => {
    const { controls, pickers, blankPickers } = facts.firstScreen;
    const empty = waitsForAPick(facts)
      ? [
          `The first screen holds ${controls === 1 ? "a control" : `${controls} controls`} and, until something is picked, no chart, at most ${FIRST_SCREEN_ROWS_MIN - 1} table row and under ${FIRST_SCREEN_FIGURES_MIN} figures.`,
        ]
      : [];
    const blank =
      facts.view === "desktop" &&
      playbook === "form-tool" &&
      pickers > 0 &&
      blankPickers === pickers
        ? [
            `The form's ${pickers === 1 ? "picker opens" : `${pickers} pickers all open`} blank, with nothing chosen until the user picks.`,
          ]
        : [];
    return [...empty, ...blank];
  },
};
