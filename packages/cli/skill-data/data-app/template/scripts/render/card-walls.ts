// The walls of cards on the page, which dense-cards and boxed-wall judge.
import type { PageHelpers } from "./page";

// Runs in the page: cards of one shape repeated as a wall of records, each a third of the screen
// wide or less: how many, and the most pieces of text one holds of its own, left out its controls',
// its tables' and any inner card's. A page's panels, stacked full width, are no wall.
export function cardWallFacts(page: PageHelpers) {
  const WALL_MIN = 3;
  const WALL_CARD_SHARE = 1 / 3;
  // A card around a wall this much of the screen wide boxes the wall; a board's lane is narrower.
  const BOXED_SHARE = 2 / 3;
  const UNCOUNTED =
    "button, a, input, select, textarea, [role='button'], [role='tab'], svg, table, [role='table'], [role='grid']";
  const viewportWidth = window.innerWidth;
  const walls = new Map<string, Element[]>();
  const shown = [...document.querySelectorAll("#root *")].filter(
    (el) =>
      !page.inMetabase(el) &&
      !page.inFrame(el) &&
      page.isCard(el) &&
      el.getBoundingClientRect().width <= viewportWidth * WALL_CARD_SHARE,
  );
  const ids = new Map<Element, number>();
  for (const card of shown) {
    const parent = card.parentElement;
    if (parent === null) {
      continue;
    }
    const id = ids.get(parent) ?? ids.size;
    ids.set(parent, id);
    const shape = [...card.children].map((child) => child.tagName).join(",");
    const key = `${id} ${card.tagName} ${card.getAttribute("class") ?? ""} ${shape}`;
    walls.set(key, [...(walls.get(key) ?? []), card]);
  }
  const cardWalls = [...walls.values()]
    .filter((cards) => cards.length >= WALL_MIN)
    .map((cards) => {
      const pieces = cards.map(
        (card) =>
          [card, ...card.querySelectorAll("*")].filter(
            (el) =>
              page.hasOwnText(el) &&
              page.isShown(el) &&
              el.closest(UNCOUNTED) === null &&
              page.cardOf(el) === card,
          ).length,
      );
      // Named for the card around the wall, such as its panel, else for the wall itself.
      const wall = cards[0].parentElement ?? cards[0];
      const around = wall.parentElement === null ? null : page.cardOf(wall.parentElement);
      return {
        label: page.nameOfCard(around ?? wall),
        cards: cards.length,
        pieces: Math.max(...pieces),
        boxed:
          around !== null && around.getBoundingClientRect().width >= viewportWidth * BOXED_SHARE,
      };
    });
  return { cardWalls };
}
