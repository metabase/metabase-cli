import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// Runs in the page: the cards that hold two lists or more of the app's own: tables, and term lists
// of a few rows.
export function cardListFacts(page: PageHelpers) {
  const LIST = "table, [role='table'], [role='grid'], dl";
  const listsByCard = new Map<Element, number>();
  for (const list of document.querySelectorAll(LIST)) {
    const nested = (list.parentElement?.closest(LIST) ?? null) !== null;
    if (nested || page.inFrame(list) || page.inMetabase(list) || !page.isShown(list)) {
      continue;
    }
    const rows = list.matches("dl")
      ? list.querySelectorAll("dt").length
      : list.querySelectorAll("tbody tr, [role='row']").length;
    const card = list.parentElement === null ? null : page.cardOf(list.parentElement);
    if (rows >= 2 && card !== null) {
      listsByCard.set(card, (listsByCard.get(card) ?? 0) + 1);
    }
  }
  const cardLists = [...listsByCard]
    .filter(([, count]) => count >= 2)
    .map(([card, count]) => ({ label: page.nameOfCard(card), lists: count }));
  return { cardLists };
}

export const cardLists: RenderRule<"card-lists"> = {
  name: "card-lists",
  fix: "give each table or list a card of its own, titled for what it lists, stacked or side by side: a record's detail is its header (who or what it is) over a small card per subject that holds more than a name (the request, the customer's history, their orders)",
  check: ({ cardLists: found }) =>
    found.map(({ label, lists }) => `${quoted(label)} holds ${lists} tables or lists in one card.`),
};
