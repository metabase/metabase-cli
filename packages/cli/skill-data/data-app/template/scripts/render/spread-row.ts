import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// Runs in the page: in each of the app's own cards, two neighbours in one row (lines of text,
// controls, small drawn boxes such as a bar) with an empty gap between them. A table, a chart and
// what Metabase draws lay out their own columns and are left out, and so is a card's head: its title
// beside a caption or a control, or the first row of a card with no title.
export function spreadRowFacts(page: PageHelpers) {
  const CONTROL =
    "input:not([type='hidden']), select, textarea, button, [role='button'], [role='combobox']";
  const OWN_LAYOUT = "table, [role='table'], [role='grid'], svg, canvas, [data-metabase]";
  // Gaps from this wide on are kept; the rule judges them.
  const GAP_KEPT = 160;
  // Two boxes share a row when their middles sit within half the taller one's height and this much
  // of each other, as a figure set against a name over its detail does.
  const ROW_SLACK = 4;
  // A drawn box in a row, such as a bar or a dot: no wider than this share of its card, no taller
  // than a control, and no thinner than a rule.
  const DRAWN_SHARE = 0.6;
  const DRAWN_HEIGHT_MAX = 48;
  const DRAWN_HEIGHT_MIN = 4;
  // A figure alone: an amount, a count or a share.
  const FIGURE = /^[-−+]?[$€£¥]?[\d.,]+[%kKmM]?$/;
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
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const el = node.parentElement;
    if (el === null || (node.textContent ?? "").trim() === "" || !page.isOwn(el) || skipped(el)) {
      continue;
    }
    if (el.closest("option, script, style") !== null) {
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const box of range.getClientRects()) {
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
    if (!page.isOwn(el) || skipped(el) || page.isCard(el) || (el.textContent ?? "").trim() !== "") {
      continue;
    }
    const card = page.cardOf(el);
    const box = el.getBoundingClientRect();
    const fill = page.channelsOf(getComputedStyle(el).backgroundColor);
    const drawn =
      card !== null &&
      fill !== null &&
      fill[3] > 0 &&
      box.width <= card.getBoundingClientRect().width * DRAWN_SHARE &&
      box.height <= DRAWN_HEIGHT_MAX &&
      box.height >= DRAWN_HEIGHT_MIN;
    if (drawn && el.querySelector(CONTROL) === null) {
      add(el, box);
    }
  }
  const nameOf = (el: Element) =>
    (el.textContent ?? "").trim() === "" && !el.matches(CONTROL) ? "a bar" : page.labelOf(el);
  const shareRow = (a: DOMRect, b: DOMRect) =>
    Math.abs(page.middleOf(a) - page.middleOf(b)) <= Math.max(a.height, b.height) / 2 + ROW_SLACK;
  // A card's head: its title's row and what starts beside it; with no title, its first row.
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
    left: string;
    right: string;
    head: boolean;
    figure: boolean;
    cardWidth: number;
    holderWidth: number;
  }[] = [];
  for (const card of new Set(boxes.map((entry) => entry.card))) {
    const inCard = boxes.filter((entry) => entry.card === card);
    const head = headEnd(inCard, card);
    const seen = new Set<string>();
    // Each pair in one row with an empty gap from the first's end to the second's start, which
    // nothing else in the card crosses.
    for (const left of inCard) {
      for (const right of inCard) {
        const gap = right.box.left - left.box.right;
        if (gap < GAP_KEPT || !shareRow(left.box, right.box)) {
          continue;
        }
        const band = {
          left: left.box.right,
          right: right.box.left,
          top: Math.min(page.middleOf(left.box), page.middleOf(right.box)) - 1,
          bottom: Math.max(page.middleOf(left.box), page.middleOf(right.box)) + 1,
        };
        const crossed = inCard.some(
          (other) =>
            other.box.left < band.right &&
            other.box.right > band.left &&
            other.box.top < band.bottom &&
            other.box.bottom > band.top,
        );
        // A name and the detail under it both reach the same figure: one row.
        const key = `${round(right.box.left)} ${round(right.box.top)}`;
        if (crossed || seen.has(key)) {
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
          head: left.box.top < head - 1 || right.box.top < head - 1,
          figure: FIGURE.test((right.el.textContent ?? "").trim()),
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

export const spreadRow: RenderRule<"spread-row"> = {
  name: "spread-row",
  fix: "group what belongs together: a table when the rows have columns, as rows that each carry the same inputs and buttons do (`DataTable`, the inputs in its columns, the buttons in `actions`), its columns sharing the card's width; or a label beside its value (`Facts`) with content across the card under them, such as the record's history. Never `justify-between` across a wide card, nor a fixed width on a row's name, which leaves the row's end empty",
  check: ({ spreads }) => {
    const found = spreads.filter(
      ({ head, gap, figure, cardWidth, holderWidth }) =>
        !head &&
        gap > SPREAD_GAP_MAX &&
        !(figure && (cardWidth <= LEDGER_WIDTH_MAX || holderWidth <= cardWidth * LEDGER_SHARE_MAX)),
    );
    const labels = [...new Set(found.map(({ label }) => label))];
    return labels.map((label) => {
      const rows = found.filter((spread) => spread.label === label);
      const widest = rows.reduce((a, b) => (b.gap > a.gap ? b : a));
      const others = rows.length - 1;
      const more =
        others === 0 ? "" : `, and ${others} more ${others === 1 ? "row" : "rows"} like it`;
      return `In ${quoted(label)}, ${quoted(widest.left)} and ${quoted(widest.right)} sit ${widest.gap}px apart in one row with nothing between, over ${SPREAD_GAP_MAX}px${more}.`;
    });
  },
};
