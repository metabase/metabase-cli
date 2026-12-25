import { errorsIn } from "./chart-error";
import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { Item, RenderRule } from "./rule";

// Runs in the page. A card's content is what it paints: its text, controls, pictures and filled
// boxes. A border is no content: a row's rule above or below it fills none of the card's width.
export function cardSpaceFacts(page: PageHelpers) {
  const CONTROL = page.controlSelector();
  const PICTURE = "img, canvas, svg, [role='img']";
  const TABLE = "table, [role='table'], [role='grid']";
  const CLIPS = /(auto|scroll|hidden)/;
  // A box's edge may land a fraction of a pixel off the one it lines up with.
  const SLACK = 1;
  const lines = page.ownTextLines();
  const painted = (el: Element) => {
    if (el.matches(`${CONTROL}, ${PICTURE}`)) {
      return true;
    }
    const fill = page.channelsOf(getComputedStyle(el).backgroundColor);
    return fill !== null && fill[3] > 0;
  };
  // A box that scrolls or clips, such as a queue, a table's container or a truncated line, shows
  // only part of a line: where it cuts the line, the edge there is the box's, not the text's. A line
  // it hides whole has no edge.
  const edgeOf = (el: Element, line: DOMRect, card: Element, box: DOMRect) => {
    const shown = { left: line.left, top: line.top, right: line.right, bottom: line.bottom };
    for (let at: Element | null = el; at !== null && at !== card; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (CLIPS.test(style.overflowY) || CLIPS.test(style.overflowX)) {
        const clip = at.getBoundingClientRect();
        shown.left = Math.max(shown.left, clip.left);
        shown.top = Math.max(shown.top, clip.top);
        shown.right = Math.min(shown.right, clip.right);
        shown.bottom = Math.min(shown.bottom, clip.bottom);
      }
    }
    if (shown.right <= shown.left || shown.bottom <= shown.top) {
      return null;
    }
    const gaps = [
      { cut: shown.left > line.left, gap: line.left - box.left },
      { cut: shown.top > line.top, gap: line.top - box.top },
      { cut: shown.right < line.right, gap: box.right - line.right },
      { cut: shown.bottom < line.bottom, gap: box.bottom - line.bottom },
    ].filter(({ cut }) => !cut);
    return gaps.length === 0 ? null : Math.min(...gaps.map(({ gap }) => gap));
  };
  const cards = [...document.querySelectorAll("#root *")].filter(
    (el) => !page.inMetabase(el) && !page.inFrame(el) && page.isCard(el),
  );
  const charts = page.chartRoots();
  const holdsChart = (card: Element) =>
    card.querySelector("[data-metabase]") !== null || charts.some((chart) => card.contains(chart));
  const ownControls = (within: ParentNode) =>
    [...within.querySelectorAll(CONTROL)]
      .filter(page.isOwn)
      .map((el) => el.getBoundingClientRect());
  const cardSpace = cards.map((card) => {
    const box = card.getBoundingClientRect();
    const inner = page.innerSpan(card);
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
    const body = headEnd === null ? [] : blocks.filter((block) => block.top >= headEnd - SLACK);
    const underHead = body.length > 0;
    const filled = (underHead ? body : blocks).map((block) => [
      block.left - inner.left,
      block.right - inner.left,
    ]);
    const edges = text.flatMap(({ el, box: line, text: words }) => {
      const distance = edgeOf(el, line, card, box);
      return distance === null ? [] : [{ text: words, distance: Math.round(distance) }];
    });
    return {
      label: page.nameOfCard(card),
      width: Math.round(box.width),
      charted: holdsChart(card),
      table: card.querySelector(TABLE) !== null,
      edge: edges.length === 0 ? null : edges.reduce((a, b) => (b.distance < a.distance ? b : a)),
      innerWidth: Math.round(inner.width),
      emptiest: page.emptiestRun(inner.width, filled),
      underHead,
      errorText: page.errorRegions(card).map(page.textOf).join("\n"),
    };
  });

  const outer = cards.filter(
    (card) => card.parentElement === null || page.cardOf(card.parentElement) === null,
  );
  const boxes = outer.map((card) => card.getBoundingClientRect());
  const content = [...lines.map(({ box }) => box), ...ownControls(document)];
  // A section's title or control, outside every card, may sit in one column only and still part
  // the rows across the whole page.
  const loose = content.filter((rect) => !boxes.some((box) => page.overlaps(box, rect)));
  const gridLeft = Math.min(...boxes.map((box) => box.left));
  const gridRight = Math.max(...boxes.map((box) => box.right));
  const lineUp = (a: number, b: number) => Math.abs(a - b) <= SLACK;
  // The gutter beside a card is to its nearest neighbour, and the one under a row to the row's
  // tallest card: a shorter card above or beside is not where the gap is set.
  const nearestLeft = (b: DOMRect) =>
    Math.max(
      ...boxes
        .filter((c) => c.right <= b.left + SLACK && page.sideBySide(c, b))
        .map((c) => c.right),
    );
  const nearestAbove = (b: DOMRect) =>
    Math.max(
      ...boxes
        .filter((c) => c.bottom <= b.top + SLACK && page.overUnder(c, b))
        .map((c) => c.bottom),
    );
  // In a grid, the row above ends at its tallest card, which may stand beside the card straight
  // above, not over the one below.
  const rowAbove = (a: DOMRect, b: DOMRect) =>
    Math.max(
      ...boxes
        .filter((c) => c.bottom <= b.top + SLACK && page.sideBySide(a, c))
        .map((c) => c.bottom),
      a.bottom,
    );
  const besideOf = (a: DOMRect, b: DOMRect) =>
    b.left >= a.right - SLACK && page.sideBySide(a, b) && lineUp(a.right, nearestLeft(b));
  const underOf = (a: DOMRect, b: DOMRect) =>
    b.top >= a.bottom - SLACK &&
    page.overUnder(a, b) &&
    lineUp(a.bottom, nearestAbove(b)) &&
    lineUp(a.bottom, rowAbove(a, b));
  const gutters = boxes.flatMap((a, i) =>
    boxes.flatMap((b, j) => {
      const across = besideOf(a, b);
      if (i === j || (!across && !underOf(a, b))) {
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
      const cardBetween = boxes.some(
        (other, k) => k !== i && k !== j && page.overlaps(band, other),
      );
      const contentBetween = content.some((rect) => page.overlaps(band, rect));
      const titleBetween = !across && loose.some((rect) => page.overlaps(rows, rect));
      if (cardBetween || contentBetween || titleBetween) {
        return [];
      }
      return [
        {
          first: page.nameOfCard(outer[i]),
          second: page.nameOfCard(outer[j]),
          across,
          charted: holdsChart(outer[i]) || holdsChart(outer[j]),
          gap: Math.round(across ? b.left - a.right : b.top - a.bottom),
        },
      ];
    }),
  );
  // A card narrowed while the page stays wide leaves a strip down the page's column. The strip is
  // the widest one down the column's whole height that no text, control or card crosses.
  const columnSpace = (main: Element) => {
    const inner = page.innerSpan(main);
    const inMain = [
      ...lines.filter(({ el }) => main.contains(el)).map(({ box }) => box),
      ...ownControls(main),
      ...boxes.filter((_, at) => main.contains(outer[at])),
    ];
    const filled = inMain.map((box) => [box.left - inner.left, box.right - inner.left]);
    return { width: Math.round(inner.width), emptiest: page.emptiestRun(inner.width, filled) };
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
const SPARSE_PERCENT = Math.round(SPARSE_SHARE * 100);

export const cardEdge: RenderRule<"card-edge"> = {
  name: "card-edge",
  fix: "keep every line at least 8px inside the card: in a flush `Panel`, pad each row on its sides, and pad the first row's top and the last row's bottom too, as the head's inset does; a long value wraps (`min-w-0`, `break-words`) instead of running out",
  check: ({ cardSpace }) =>
    cardSpace.flatMap(({ label, edge }) =>
      edge !== null && edge.distance < EDGE_MIN
        ? [
            `${quoted(edge.text)} in ${quoted(label)} sits ${edge.distance}px from the card's edge, under ${EDGE_MIN}px.`,
          ]
        : [],
    ),
};

type Gutter = Item<"gutters">;

// Each card's name quoted alone, so a name that holds "and" or "over" stays one name.
function cardsOf({ first, second, across }: Gutter): string {
  return `${quoted(first)} ${across ? "and" : "over"} ${quoted(second)}`;
}

export const mixedGutters: RenderRule<"mixed-gutters"> = {
  name: "mixed-gutters",
  fix: "set one gap between every pair of cards, across and down: `gap-region` on every grid and column of cards, with `gap-section` only before a section's own title, between two groups of cards",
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
        `Cards sit ${narrowest.gap}px apart (${cardsOf(narrowest)}) and ${widest.gap}px apart (${cardsOf(widest)}).`,
      ];
    }
    return narrowest.gap >= UNTITLED_GAP_MAX
      ? [
          `Cards sit ${narrowest.gap}px apart (${cardsOf(narrowest)}) with no title between them, a section's gap inside one group.`,
        ]
      : [];
  },
};

export const sparseCard: RenderRule<"sparse-card"> = {
  name: "sparse-card",
  fix: "give it what the decision needs (the figures behind a status, the record's recent history, what each choice changes), reaching across the card; or set it beside the content it belongs with, cards side by side; or fold a lone picker or title into the page header. Never narrow a card alone: the page beside it stays empty",
  check: ({ view, cardSpace, pageSpace }) => [
    ...cardSpace.flatMap(
      ({ label, width, charted, table, innerWidth, emptiest, underHead, errorText }) => {
        // A card whose query failed holds only its error, which chart-error names.
        const failed = errorsIn(errorText).length > 0;
        const judged = width >= SPARSE_WIDTH_MIN && !charted && !table && !failed;
        const down = underHead ? "under its head" : "from top to bottom";
        return judged && emptiest > innerWidth * SPARSE_SHARE
          ? [
              `${quoted(label)} leaves a ${emptiest}px strip of its ${innerWidth}px width empty ${down}, over ${SPARSE_PERCENT}% of it.`,
            ]
          : [];
      },
    ),
    ...pageSpace.flatMap(({ width, emptiest }) =>
      view === "desktop" && emptiest > width * SPARSE_SHARE
        ? [
            `The page's content leaves a ${emptiest}px strip of its ${width}px column empty from top to bottom, over ${SPARSE_PERCENT}% of it.`,
          ]
        : [],
    ),
  ],
};
