import type { PageHelpers } from "./page";
import { quoted } from "./rule";
import type { RenderRule } from "./rule";

// A page of a list the app draws: more rows than this make its card run on.
export const LIST_PAGE_SIZE = 10;
// More rows than this in a list the app draws with no pager, such as a receipt's lines, run on past
// a screen.
const UNPAGED_LIST_MAX = 25;
// More rows than this in a Metabase table make its card a spreadsheet.
const METABASE_TABLE_ROWS_MAX = 10;

// Runs in the page: lists and tables of the app's own longer than `listMax`, and whether a pager or
// a "show more" sits by them.
export function listFacts(page: PageHelpers, listMax: number) {
  const lists = [
    ...document.querySelectorAll("table, ul, ol, [role='list'], [role='table'], [role='grid']"),
  ].flatMap((el) => {
    if (page.inFrame(el) || el.closest("nav") !== null || page.inMetabase(el)) {
      return [];
    }
    const rows = el.matches("table")
      ? el.querySelectorAll("tbody tr").length
      : el.matches("[role='table'], [role='grid']")
        ? el.querySelectorAll("[role='row']").length
        : el.children.length;
    if (rows <= listMax) {
      return [];
    }
    const scope = el.closest("section") ?? el.parentElement ?? el;
    const pager =
      scope.querySelector("nav[aria-label$='pages'], [aria-label='Next page']") !== null;
    const more = [...scope.querySelectorAll("button, a")].some((button) =>
      /show (?:more|all)|load more|next/i.test(button.textContent ?? ""),
    );
    const label =
      page.panelOf(el) ?? el.getAttribute("aria-label") ?? `A ${el.tagName.toLowerCase()}`;
    return [{ label, rows, paged: pager || more }];
  });
  return { lists };
}

export const pager: RenderRule<"pager"> = {
  name: "pager",
  fix: "page the list at 10 rows with its count, or `limit` the question; a Metabase table shows at most 10 rows, its question `limit`ed",
  check: ({ lists, metabaseTables }) => {
    const long = lists.flatMap((list) => {
      if (list.paged) {
        return list.rows > LIST_PAGE_SIZE
          ? [`${quoted(list.label)} shows ${list.rows} rows a page, past ${LIST_PAGE_SIZE}.`]
          : [];
      }
      return list.rows > UNPAGED_LIST_MAX
        ? [`${quoted(list.label)} lists ${list.rows} rows with no pager.`]
        : [];
    });
    const tall = metabaseTables.flatMap((table) =>
      table.rows > METABASE_TABLE_ROWS_MAX
        ? [
            `Metabase's table ${quoted(table.label)} shows ${table.rows} rows, past ${METABASE_TABLE_ROWS_MAX}.`,
          ]
        : [],
    );
    return [...long, ...tall];
  },
};
