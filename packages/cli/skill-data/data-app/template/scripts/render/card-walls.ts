import type { PageHelpers } from "./page";

interface Wall {
  holder: Element;
  cards: Element[];
}

// Runs in the page: cards of one tag and width repeated as a wall of records, each a third of the
// screen wide or less: how many, and the most pieces of text one holds of its own, left out its
// controls', its tables', its lists' and any inner card's. A link or a list item around exactly one
// card stands for it in the wall. A page's panels, stacked full width, are no wall. Widths are the
// layout viewport's: a phone zooms out to fit a page wider than its screen, which grows `innerWidth`.
export function cardWallFacts(page: PageHelpers) {
  const WALL_MIN = 3;
  const WALL_CARD_SHARE = 1 / 3;
  // A card around a wall this much of the screen wide boxes the wall; a board's lane is narrower.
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
    // A status's class or an optional badge sets one card apart from the rest, but not its width.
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
      // Named for the card around the wall, such as its panel, else for the wall itself.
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
