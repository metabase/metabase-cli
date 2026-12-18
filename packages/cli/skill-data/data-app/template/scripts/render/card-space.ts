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
  const holdsChart = (card: Element) =>
    card.querySelector("[data-metabase]") !== null ||
    page.chartRoots().some((chart) => card.contains(chart));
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
    // A card's width is spent by its body: the head's caption or control, at the far end of its
    // title, says nothing of how the content under it fills the card.
    const title = page.titleOf(card);
    const headEnd =
      title === null ? null : page.rowEnd(title.getBoundingClientRect().bottom, blocks);
    const body = headEnd === null ? [] : blocks.filter((block) => block.top >= headEnd - 1);
    const across = page.coverage(
      innerWidth,
      (body.length === 0 ? blocks : body).map((block) => [
        block.left - innerLeft,
        block.right - innerLeft,
      ]),
    );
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
      charted: holdsChart(card),
      table: card.querySelector(TABLE) !== null,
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
  // A section's title or control, outside every card, may sit in one column only and still part
  // the rows across the whole page.
  const loose = content.filter((rect) => !boxes.some((box) => page.overlaps(box, rect)));
  const gridLeft = Math.min(...boxes.map((box) => box.left));
  const gridRight = Math.max(...boxes.map((box) => box.right));
  // The gutter beside a card is to its nearest neighbour, and the one under a row to the row's
  // tallest card: a shorter card above or beside is not where the gap is set.
  const nearestLeft = (b: DOMRect) =>
    Math.max(
      ...boxes.filter((c) => c.right <= b.left + 1 && page.sideBySide(c, b)).map((c) => c.right),
    );
  const nearestAbove = (b: DOMRect) =>
    Math.max(
      ...boxes.filter((c) => c.bottom <= b.top + 1 && page.overUnder(c, b)).map((c) => c.bottom),
    );
  // In a grid, the row above ends at its tallest card, which may stand beside the card straight
  // above, not over the one below.
  const rowAbove = (a: DOMRect, b: DOMRect) =>
    Math.max(
      ...boxes.filter((c) => c.bottom <= b.top + 1 && page.sideBySide(a, c)).map((c) => c.bottom),
      a.bottom,
    );
  const gutters = boxes.flatMap((a, i) =>
    boxes.flatMap((b, j) => {
      const across =
        b.left >= a.right - 1 && page.sideBySide(a, b) && Math.abs(a.right - nearestLeft(b)) <= 1;
      const down =
        b.top >= a.bottom - 1 &&
        page.overUnder(a, b) &&
        Math.abs(a.bottom - nearestAbove(b)) <= 1 &&
        Math.abs(a.bottom - rowAbove(a, b)) <= 1;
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
      const rows = new DOMRect(gridLeft, a.bottom, gridRight - gridLeft, b.top - a.bottom);
      const between =
        boxes.some((other, k) => k !== i && k !== j && page.overlaps(band, other)) ||
        content.some((rect) => page.overlaps(band, rect)) ||
        (!across && loose.some((rect) => page.overlaps(rows, rect)));
      return between
        ? []
        : [
            {
              between: `${page.nameOfCard(outer[i])} ${across ? "and" : "over"} ${page.nameOfCard(outer[j])}`,
              across,
              charted: holdsChart(outer[i]) || holdsChart(outer[j]),
              gap: Math.round(across ? b.left - a.right : b.top - a.bottom),
            },
          ];
    }),
  );
  // The page's content column, when it holds cards: the widest strip down its whole height that no
  // text, control or card crosses, as a card narrowed while the page stays wide leaves.
  const columnSpace = (main: Element) => {
    const column = main.getBoundingClientRect();
    const style = getComputedStyle(main);
    const left = column.left + Number.parseFloat(style.paddingLeft);
    const width = column.right - Number.parseFloat(style.paddingRight) - left;
    const inMain = [
      ...lines.filter(({ el }) => main.contains(el)).map(({ box }) => box),
      ...[...main.querySelectorAll(CONTROL)]
        .filter(page.isOwn)
        .map((el) => el.getBoundingClientRect()),
      ...boxes.filter((_, at) => main.contains(outer[at])),
    ];
    const reach = page.coverage(
      width,
      inMain.map((box) => [box.left - left, box.right - left]),
    );
    return { width: Math.round(width), emptiest: page.longestRun(reach) };
  };
  const main = document.querySelector("main");
  const pageSpace =
    main !== null && outer.some((card) => main.contains(card)) ? [columnSpace(main)] : [];
  return { cardSpace, gutters, pageSpace };
}

const EDGE_MIN = 8;
const GUTTER_SPREAD_MAX = 8;
// Cards this far apart with no title between them are spaced as sections, not as one group.
const UNTITLED_GAP_MAX = 40;
const SPARSE_WIDTH_MIN = 560;
const SPARSE_SHARE = 0.3;

export const cardEdge: RenderRule<"card-edge"> = {
  name: "card-edge",
  fix: "keep every line at least 8px inside the card: in a flush `Panel`, pad each row on its sides, and pad the first row's top and the last row's bottom too, as the head's inset does; a long value wraps (`min-w-0`, `break-words`) instead of running out",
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
  check: ({ view, gutters: all }) => {
    // A dashboard's rows of charts may stand a section apart.
    const gutters = all.filter(({ charted }) => !charted);
    // A phone stacks a desktop row into the column, its gap with it, so it keeps both gaps.
    if (view !== "desktop" || gutters.length === 0) {
      return [];
    }
    const narrowest = gutters.reduce((a, b) => (b.gap < a.gap ? b : a));
    const widest = gutters.reduce((a, b) => (b.gap > a.gap ? b : a));
    if (widest.gap - narrowest.gap > GUTTER_SPREAD_MAX) {
      return [
        `Cards sit ${narrowest.gap}px apart (${quoted(narrowest.between)}) and ${widest.gap}px apart (${quoted(widest.between)}).`,
      ];
    }
    return narrowest.gap >= UNTITLED_GAP_MAX
      ? [
          `Cards sit ${narrowest.gap}px apart (${quoted(narrowest.between)}) with no title between them, a section's gap inside one group.`,
        ]
      : [];
  },
};

export const sparseCard: RenderRule<"sparse-card"> = {
  name: "sparse-card",
  fix: "give it what the decision needs (the figures behind a status, the record's recent history, what each choice changes), reaching across the card; or set it beside the content it belongs with, cards side by side; or fold a lone picker or title into the page header. Never narrow a card alone: the page beside it stays empty",
  check: ({ view, cardSpace, pageSpace }) => [
    ...cardSpace.flatMap(({ label, width, charted, table, innerWidth, emptiest }) =>
      width >= SPARSE_WIDTH_MIN && !charted && !table && emptiest > innerWidth * SPARSE_SHARE
        ? [
            `${quoted(label)} leaves a ${emptiest}px strip of its ${innerWidth}px width empty from top to bottom, over 30% of it.`,
          ]
        : [],
    ),
    ...pageSpace.flatMap(({ width, emptiest }) =>
      view === "desktop" && emptiest > width * SPARSE_SHARE
        ? [
            `The page's content leaves a ${emptiest}px strip of its ${width}px column empty from top to bottom, over 30% of it.`,
          ]
        : [],
    ),
  ],
};
