import { quoted } from "./rule";
import type { RenderRule } from "./rule";

export const boxedWall: RenderRule<"boxed-wall"> = {
  name: "boxed-wall",
  fix: "take the wall out of its outer card: its title and sort over it in a section of its own (`PanelHead`), each card its own card on the page ground, and the pager under the wall",
  check: ({ cardWalls }) =>
    cardWalls.flatMap(({ label, cards, boxed }) =>
      boxed ? [`${cards} cards sit inside the card ${quoted(label)}.`] : [],
    ),
};
