import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// Runs in the page. A card's content is what it paints: its text, controls, pictures and boxes.
export function cardSpaceFacts(page: PageHelpers) {
  const CONTROL =
    "input:not([type='hidden']), select, textarea, button, [role='button'], [role='combobox']";
  const PICTURE = "img, canvas, svg, [role='img']";
  const TABLE = "table, [role='table'], [role='grid']";
  const CLIPS = /(auto|scroll|hidden)/;
  const lines: { box: DOMRect; el: Element }[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const el = node.parentElement;
    if (
      el === null ||
      (node.textContent ?? "").trim() === "" ||
      !page.isOwn(el) ||
      el.closest("option, script, style") !== null
    ) {
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const box of range.getClientRects()) {
      if (box.width > 0 && box.height > 0) {
        lines.push({ box, el });
      }
    }
  }
  const painted = (el: Element) => {
    if (el.matches(`${CONTROL}, ${PICTURE}`)) {
      return true;
    }
    const style = getComputedStyle(el);
    const fill = page.channelsOf(style.backgroundColor);
    return (fill !== null && fill[3] > 0) || Number.parseFloat(style.borderTopWidth) > 0;
  };
  // Text in a box that scrolls or clips, such as a queue or a truncated line, runs under the edge.
  const clipped = (el: Element, card: Element) => {
    for (let at: Element | null = el; at !== null && at !== card; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (CLIPS.test(style.overflowY) || CLIPS.test(style.overflowX)) {
        return true;
      }
    }
    return false;
  };
  const cards = [...document.querySelectorAll("#root *")].filter(
    (el) => !page.inMetabase(el) && !page.inFrame(el) && page.isCard(el),
  );
  const cardSpace = cards.map((card) => {
    const box = card.getBoundingClientRect();
    const style = getComputedStyle(card);
    const innerLeft = box.left + Number.parseFloat(style.paddingLeft);
    const innerWidth = box.right - Number.parseFloat(style.paddingRight) - innerLeft;
    // A menu or a fixed badge positioned out of the card isn't its content.
    const inCard = (rect: DOMRect) => page.overlaps(box, rect);
    const text = lines.filter(({ el, box: line }) => card.contains(el) && inCard(line));
    const blocks = [
      ...text.map((line) => line.box),
      ...[...card.querySelectorAll("*")]
        .filter(
          (el) =>
            page.isShown(el) && (el.parentElement?.closest("svg") ?? null) === null && painted(el),
        )
        .map((el) => el.getBoundingClientRect())
        .filter(inCard),
    ];
    const charted =
      card.querySelector("[data-metabase]") !== null ||
      page.chartRoots().some((chart) => card.contains(chart));
    const covered = page.coverage(
      box.height,
      blocks.map((block) => [block.top - box.top, block.bottom - box.top]),
    );
    const across = page.coverage(
      innerWidth,
      blocks.map((block) => [block.left - innerLeft, block.right - innerLeft]),
    );
    const first = covered.indexOf(true);
    const last = covered.lastIndexOf(true);
    const innerGap = first < 0 ? 0 : page.longestRun(covered.slice(first, last + 1));
    const edges = text
      .filter(({ el }) => !clipped(el, card))
      .map(({ box: line }) =>
        Math.min(
          line.left - box.left,
          line.top - box.top,
          box.right - line.right,
          box.bottom - line.bottom,
        ),
      );
    return {
      label: page.nameOfCard(card),
      width: Math.round(box.width),
      height: Math.round(box.height),
      charted,
      table: card.querySelector(TABLE) !== null,
      emptyBottom: last < 0 ? 0 : covered.length - 1 - last,
      innerGap,
      edge: edges.length === 0 ? null : Math.round(Math.min(...edges)),
      innerWidth: Math.round(innerWidth),
      emptiest: page.longestRun(across),
    };
  });

  // Two outer cards side by side, or one over the other in one column, with nothing between them.
  const outer = cards.filter(
    (card) => card.parentElement === null || page.cardOf(card.parentElement) === null,
  );
  const boxes = outer.map((card) => card.getBoundingClientRect());
  const content = [
    ...lines.map(({ box }) => box),
    ...[...document.querySelectorAll(CONTROL)]
      .filter(page.isOwn)
      .map((el) => el.getBoundingClientRect()),
  ];
  const gutters = boxes.flatMap((a, i) =>
    boxes.flatMap((b, j) => {
      const across = b.left >= a.right - 1 && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
      const down =
        b.top >= a.bottom - 1 && Math.abs(a.left - b.left) <= 1 && Math.abs(a.right - b.right) <= 1;
      if (i === j || (!across && !down)) {
        return [];
      }
      const band = across
        ? new DOMRect(
            a.right,
            Math.max(a.top, b.top),
            b.left - a.right,
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
          )
        : new DOMRect(
            Math.max(a.left, b.left),
            a.bottom,
            Math.min(a.right, b.right) - Math.max(a.left, b.left),
            b.top - a.bottom,
          );
      const between =
        boxes.some((other, k) => k !== i && k !== j && page.overlaps(band, other)) ||
        content.some((rect) => page.overlaps(band, rect));
      return between
        ? []
        : [
            {
              between: `${page.nameOfCard(outer[i])} ${across ? "and" : "over"} ${page.nameOfCard(outer[j])}`,
              across,
              gap: Math.round(across ? b.left - a.right : b.top - a.bottom),
            },
          ];
    }),
  );
  return { cardSpace, gutters };
}

const SECTION_GAP = 48;
const EMPTY_BOTTOM_SHARE = 0.25;
const EDGE_MIN = 8;
const GUTTER_SPREAD_MAX = 8;
const SPARSE_WIDTH_MIN = 560;
const SPARSE_SHARE = 0.3;

export const emptyCard: RenderRule<"empty-card"> = {
  name: "empty-card",
  fix: "end the card where its content does: a card beside a taller one aligns to the start of its row (`items-start` on the grid or flex row, which `Panel` does by itself), and its parts stand apart by the card's own gap, never the page's `gap-section`",
  check: ({ cardSpace }) =>
    cardSpace.flatMap(({ label, height, charted, emptyBottom, innerGap }) => {
      // A chart's card sizes to its row on purpose.
      if (charted) {
        return [];
      }
      if (emptyBottom > SECTION_GAP && emptyBottom > height * EMPTY_BOTTOM_SHARE) {
        return [`${quoted(label)} ends ${emptyBottom}px below its content, in a ${height}px card.`];
      }
      return innerGap > SECTION_GAP
        ? [`${quoted(label)} holds a ${innerGap}px band with nothing in it, over ${SECTION_GAP}px.`]
        : [];
    }),
};

export const cardEdge: RenderRule<"card-edge"> = {
  name: "card-edge",
  fix: "keep every line inside the card's padding: a flush `Panel`'s rows carry their own inline padding, as its head does, and a long value wraps (`min-w-0`, `break-words`) instead of running out",
  check: ({ cardSpace }) =>
    cardSpace.flatMap(({ label, edge }) =>
      edge !== null && edge < EDGE_MIN
        ? [`Text in ${quoted(label)} sits ${edge}px from the card's edge, under ${EDGE_MIN}px.`]
        : [],
    ),
};

export const mixedGutters: RenderRule<"mixed-gutters"> = {
  name: "mixed-gutters",
  fix: "set one gap between every pair of cards, across and down: `gap-region` on every grid and column of cards, with `gap-section` only between sections that carry a title",
  check: ({ view, gutters }) => {
    // A phone stacks a desktop row into the column, its gap with it, so it keeps both gaps.
    if (view !== "desktop" || gutters.length === 0) {
      return [];
    }
    const narrowest = gutters.reduce((a, b) => (b.gap < a.gap ? b : a));
    const widest = gutters.reduce((a, b) => (b.gap > a.gap ? b : a));
    return widest.gap - narrowest.gap > GUTTER_SPREAD_MAX
      ? [
          `Cards sit ${narrowest.gap}px apart (${quoted(narrowest.between)}) and ${widest.gap}px apart (${quoted(widest.between)}).`,
        ]
      : [];
  },
};

export const sparseCard: RenderRule<"sparse-card"> = {
  name: "sparse-card",
  fix: 'give the card what the decision needs (the figures behind a status, the record\'s recent history), fold a lone picker or title into the page header, or narrow the column or the page (`AppShell width="page"`) to its content',
  check: ({ cardSpace }) =>
    cardSpace.flatMap(({ label, width, charted, table, innerWidth, emptiest }) =>
      width >= SPARSE_WIDTH_MIN && !charted && !table && emptiest > innerWidth * SPARSE_SHARE
        ? [
            `${quoted(label)} leaves a ${emptiest}px strip of its ${innerWidth}px width empty from top to bottom, over 30% of it.`,
          ]
        : [],
    ),
};
