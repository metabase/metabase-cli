import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// A box more than this many times as tall as the one number it holds, its comparison included,
// leaves the number floating in it: a chart's size around a `scalar`.
const FIGURE_BOX_MAX = 4;

// Runs in the page: each number Metabase draws as a `scalar` or `smartscalar`: the height of the
// box it sits in, its chart frame's or else its own, and of the number with its comparison.
export function figureFacts(page: PageHelpers) {
  const FRAME = '[class*="chartFrame"]';
  const figures = [...document.querySelectorAll("[data-testid='scalar-content']")].flatMap(
    (content) => {
      if (!page.isShown(content)) {
        return [];
      }
      const box =
        content.closest(FRAME) ?? content.closest("[data-testid='scalar-root']") ?? content;
      return [
        {
          label: page.panelOf(box) ?? page.cardLabel(content),
          box: Math.round(box.getBoundingClientRect().height),
          content: Math.round(content.getBoundingClientRect().height),
        },
      ];
    },
  );
  return { figures };
}

export const tallFigure: RenderRule<"tall-figure"> = {
  name: "tall-figure",
  fix: "draw a headline number in a `Chart` at the `figure` size, which holds a `scalar` or `smartscalar` in a box little taller than it: a chart's size leaves the number floating in an empty box",
  check: ({ figures }) =>
    figures.flatMap(({ label, box, content }) =>
      box > content * FIGURE_BOX_MAX
        ? [
            `${quoted(label)} draws one number ${content}px tall in a ${box}px box, over ${FIGURE_BOX_MAX} times its height.`,
          ]
        : [],
    ),
};
