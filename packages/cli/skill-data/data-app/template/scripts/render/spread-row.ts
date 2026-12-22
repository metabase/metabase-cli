import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// Runs in the page: in each of the app's own cards, two neighbours in one row (lines of text,
// controls, small drawn boxes such as a bar) with an empty gap between them. A table, a chart and
// what Metabase draws lay out their own columns and are left out. A pair in a card's head, its title
// beside a caption or a control or the first row of a card with no title, is marked `head`, and the
// rule passes it.
export function spreadRowFacts(page: PageHelpers) {
  const CONTROL = page.controlSelector();
  const OWN_LAYOUT = "table, [role='table'], [role='grid'], svg, canvas, [data-metabase]";
  // Narrower gaps never reach the rule's floor, so they are not kept.
  const GAP_KEPT = 160;
  // Two boxes share a row when their middles sit within half the taller one's height, plus this
  // much, of each other, as a figure set against a name over its detail does.
  const ROW_SLACK = 4;
  // A box's edge may land a fraction of a pixel off the one it lines up with.
  const SLACK = 1;
  // A drawn box in a row, such as a bar or a dot: no wider than this share of its card, no taller
  // than a control, and thicker than a rule.
  const DRAWN_SHARE = 0.6;
  const DRAWN_HEIGHT_MAX = 48;
  const DRAWN_HEIGHT_MIN = 4;
  const round = Math.round;
  const charts = page.chartRoots();
  const skipped = (el: Element) =>
    el.closest(OWN_LAYOUT) !== null || charts.some((chart) => chart.contains(el));
  const boxes: { box: DOMRect; el: Element; card: Element }[] = [];
  const add = (el: Element, box: DOMRect) => {
    const card = page.cardOf(el);
    if (card !== null && box.width > 0 && box.height > 0) {
      boxes.push({ box, el, card });
    }
  };
  for (const { box, el } of page.ownTextLines()) {
    if (!skipped(el)) {
      add(el, box);
    }
  }
  // A control most of its card wide, such as a row drawn as a button, holds the row rather than
  // sitting in it: its text and bars stand for it.
  for (const el of document.querySelectorAll(CONTROL)) {
    const card = page.cardOf(el);
    const box = el.getBoundingClientRect();
    const holdsRow = card !== null && box.width > card.getBoundingClientRect().width * DRAWN_SHARE;
    if (page.isOwn(el) && !skipped(el) && !holdsRow) {
      add(el, box);
    }
  }
  for (const el of document.querySelectorAll("#root *")) {
    if (!page.isOwn(el) || skipped(el) || page.isCard(el) || el.textContent.trim() !== "") {
      continue;
    }
    const card = page.cardOf(el);
    const box = el.getBoundingClientRect();
    const fill = page.channelsOf(getComputedStyle(el).backgroundColor);
    const filled = fill !== null && fill[3] > 0;
    const sized =
      box.height <= DRAWN_HEIGHT_MAX &&
      box.height >= DRAWN_HEIGHT_MIN &&
      card !== null &&
      box.width <= card.getBoundingClientRect().width * DRAWN_SHARE;
    if (filled && sized && el.querySelector(CONTROL) === null) {
      add(el, box);
    }
  }
  // A drawn box has no text to name it by: null.
  const nameOf = (el: Element) =>
    el.textContent.trim() === "" && !el.matches(CONTROL) ? null : page.textOf(el);
  const shareRow = (a: DOMRect, b: DOMRect) =>
    Math.abs(page.middleOf(a) - page.middleOf(b)) <= Math.max(a.height, b.height) / 2 + ROW_SLACK;
  // Two fields side by side, each a label over a control of its own, are a form's columns, not a
  // row: the first part around a label that holds a control, short of the part both share, sets
  // that control under the label.
  const labelsField = (text: Element, box: DOMRect, other: Element) => {
    for (let at = text.parentElement; at !== null && !at.contains(other); at = at.parentElement) {
      const control = at.querySelector(CONTROL);
      if (control !== null) {
        return control.getBoundingClientRect().top >= box.bottom - SLACK;
      }
    }
    return false;
  };
  const headEnd = (inCard: typeof boxes, card: Element) => {
    const anchor =
      page.titleOf(card)?.getBoundingClientRect() ??
      inCard.reduce((a, b) => (b.box.top < a.box.top ? b : a)).box;
    return page.rowEnd(
      anchor.bottom,
      inCard.map((entry) => entry.box),
    );
  };
  const spreads: {
    label: string;
    gap: number;
    left: string | null;
    right: string | null;
    head: boolean;
    figure: boolean;
    cardWidth: number;
    holderWidth: number;
  }[] = [];
  for (const card of new Set(boxes.map((entry) => entry.card))) {
    const inCard = boxes.filter((entry) => entry.card === card);
    const head = headEnd(inCard, card);
    const seen = new Set<string>();
    for (const left of inCard) {
      for (const right of inCard) {
        const gap = right.box.left - left.box.right;
        if (gap < GAP_KEPT || !shareRow(left.box, right.box)) {
          continue;
        }
        const top = Math.min(page.middleOf(left.box), page.middleOf(right.box)) - SLACK;
        const bottom = Math.max(page.middleOf(left.box), page.middleOf(right.box)) + SLACK;
        const band = { left: left.box.right, right: right.box.left, top, bottom };
        const crossed = inCard.some((other) => page.overlaps(band, other.box));
        const fields =
          labelsField(left.el, left.box, right.el) && labelsField(right.el, right.box, left.el);
        // A name and the detail under it both reach the same figure: one row.
        const key = `${round(right.box.left)} ${round(right.box.top)}`;
        if (crossed || fields || seen.has(key)) {
          continue;
        }
        seen.add(key);
        let holder: Element = left.el;
        while (!holder.contains(right.el) && holder.parentElement !== null) {
          holder = holder.parentElement;
        }
        spreads.push({
          label: page.nameOfCard(card),
          gap: round(gap),
          left: nameOf(left.el),
          right: nameOf(right.el),
          head: left.box.top < head - SLACK || right.box.top < head - SLACK,
          figure: page.isFigure(right.el.textContent),
          cardWidth: round(card.getBoundingClientRect().width),
          holderWidth: round(holder.getBoundingClientRect().width),
        });
      }
    }
  }
  return { spreads };
}

// Two neighbours in one row of a card further apart than this, with nothing between them, read as
// two things, not a label and its value.
const SPREAD_GAP_MAX = 320;
// In a card this narrow, or in a part of a card at most half its width, figures set at the edge
// line up down a ledger, as `FigureList`'s and `Legend`'s do in a chart's aside.
const LEDGER_WIDTH_MAX = 600;
const LEDGER_SHARE_MAX = 0.5;

// A drawn box, such as a bar or a dot, is no page text to quote.
function named(text: string | null): string {
  return text === null ? "a bar" : quoted(text);
}

export const spreadRow: RenderRule<"spread-row"> = {
  name: "spread-row",
  fix: "group what belongs together: a table when the rows have columns, as rows that each carry the same inputs and buttons do (`DataTable`, the inputs in its columns, the buttons in `actions`), its columns sharing the card's width; or a label beside its value (`Facts`) with content across the card under them, such as the record's history. Never `justify-between` across a wide card, nor a fixed width on a row's name, which leaves the row's end empty",
  check: ({ spreads }) => {
    const found = spreads.filter(({ head, gap, figure, cardWidth, holderWidth }) => {
      const inLedger = cardWidth <= LEDGER_WIDTH_MAX || holderWidth <= cardWidth * LEDGER_SHARE_MAX;
      return !head && gap > SPREAD_GAP_MAX && !(figure && inLedger);
    });
    const labels = [...new Set(found.map(({ label }) => label))];
    return labels.map((label) => {
      const rows = found.filter((spread) => spread.label === label);
      const widest = rows.reduce((a, b) => (b.gap > a.gap ? b : a));
      const others = rows.length - 1;
      const more =
        others === 0 ? "" : `, and ${others} more ${others === 1 ? "row" : "rows"} like it`;
      return `In ${quoted(label)}, ${named(widest.left)} and ${named(widest.right)} sit ${widest.gap}px apart in one row with nothing between, over ${SPREAD_GAP_MAX}px${more}.`;
    });
  },
};
