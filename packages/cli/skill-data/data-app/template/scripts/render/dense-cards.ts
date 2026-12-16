import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// The pieces of text a card in a wall of cards holds before it reads as noise.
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
