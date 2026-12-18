import type { PageHelpers } from "./page";

// Runs in the page: Metabase's tables, each column's title over the text of its first few cells.
export function metabaseTableFacts(page: PageHelpers) {
  const SAMPLE_CELLS = 5;
  const roots = [...document.querySelectorAll("[data-testid='table-root']")].filter(page.isShown);
  const metabaseTables = roots.map((root) => {
    const section = root.closest("section");
    const bodyCells = [...root.querySelectorAll("[role='gridcell'][data-column-id]")];
    const columnTexts = [...root.querySelectorAll("[role='columnheader'][data-header-id]")]
      .filter(page.isShown)
      .map((header) => {
        const id = header.getAttribute("data-header-id");
        const cells = bodyCells.filter((cell) => cell.getAttribute("data-column-id") === id);
        return { title: page.textOf(header), cells: cells.slice(0, SAMPLE_CELLS).map(page.textOf) };
      });
    return {
      label: (section === null ? null : page.headingIn(section)) ?? page.panelOf(root) ?? "A table",
      columnTexts,
    };
  });
  return { metabaseTables };
}
