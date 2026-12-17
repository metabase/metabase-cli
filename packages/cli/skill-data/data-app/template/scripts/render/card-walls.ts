import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

interface Wall {
  holder: Element;
  cards: Element[];
}

// Runs in the page: cards of one tag and width, a third of the screen or narrower, repeated as a wall.
// Widths are the layout viewport's: a phone zooms out to fit a page wider than its screen, which
// grows `innerWidth`.
export function cardWallFacts(page: PageHelpers) {
  const WALL_MIN = 3;
  const WALL_CARD_SHARE = 1 / 3;
  // A board's lane, narrower than this, holds its cards on purpose.
  const BOXED_SHARE = 2 / 3;
  const UNCOUNTED =
    "button, a, input, select, textarea, [role='button'], [role='tab'], svg, table, [role='table'], [role='grid'], ul, ol, dl";
  const viewportWidth = document.documentElement.clientWidth;
  const walls = new Map<string, Wall>();
  const shown = [...document.querySelectorAll("#root *")].filter(
    (el) =>
      !page.inMetabase(el) &&
      !page.inFrame(el) &&
      page.isCard(el) &&
      el.getBoundingClientRect().width <= viewportWidth * WALL_CARD_SHARE,
  );
  const ids = new Map<Element, number>();
  for (const card of shown) {
    let unit = card;
    while (
      unit.parentElement?.matches("a, li") === true &&
      unit.parentElement.children.length === 1
    ) {
      unit = unit.parentElement;
    }
    const holder = unit.parentElement;
    if (holder === null) {
      continue;
    }
    const id = ids.get(holder) ?? ids.size;
    ids.set(holder, id);
    // Never by class, which a status sets on one card of the wall.
    const key = `${id} ${card.tagName} ${Math.round(card.getBoundingClientRect().width)}`;
    walls.set(key, { holder, cards: [...(walls.get(key)?.cards ?? []), card] });
  }
  const cardWalls = [...walls.values()]
    .filter(({ cards }) => cards.length >= WALL_MIN)
    .map(({ holder, cards }) => {
      const pieces = cards.map(
        (card) =>
          [card, ...card.querySelectorAll("*")].filter((el) => {
            const uncounted = el.closest(UNCOUNTED);
            return (
              page.hasOwnText(el) &&
              page.isShown(el) &&
              (uncounted === null || !card.contains(uncounted)) &&
              page.cardOf(el) === card
            );
          }).length,
      );
      const around = holder.parentElement === null ? null : page.cardOf(holder.parentElement);
      return {
        label: page.nameOfCard(around ?? holder),
        cards: cards.length,
        pieces: Math.max(...pieces),
        boxed:
          around !== null && around.getBoundingClientRect().width >= viewportWidth * BOXED_SHARE,
      };
    });
  return { cardWalls };
}

const CARD_PIECES_MAX = 8;

export const denseCards: RenderRule<"dense-cards"> = {
  name: "dense-cards",
  fix: "keep a card in a wall to what the reader compares across the wall (its name, the one figure, its change, a status or an action) and move the rest to the record's own view or a table",
  check: ({ cardWalls }) =>
    cardWalls.flatMap(({ label, cards, pieces }) =>
      pieces > CARD_PIECES_MAX
        ? [
            `${cards} cards under ${quoted(label)} hold up to ${pieces} pieces of text each, over ${CARD_PIECES_MAX}.`,
          ]
        : [],
    ),
};

export const boxedWall: RenderRule<"boxed-wall"> = {
  name: "boxed-wall",
  fix: "take the wall out of its outer card: its title and sort over it in a section of its own (`PanelHead`), each card its own card on the page ground, and the pager under the wall",
  check: ({ cardWalls }) =>
    cardWalls.flatMap(({ label, cards, boxed }) =>
      boxed ? [`${cards} cards sit inside the card ${quoted(label)}.`] : [],
    ),
};
