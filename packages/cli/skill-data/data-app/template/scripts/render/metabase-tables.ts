import type { PageHelpers } from "./page";

// Runs in the page: Metabase's tables and their body rows.
export function metabaseTableFacts(page: PageHelpers) {
  const roots = [...document.querySelectorAll("[data-testid='table-root']")].filter(page.isShown);
  const metabaseTables = roots.map((root) => {
    const section = root.closest("section");
    return {
      label: (section === null ? null : page.headingIn(section)) ?? page.panelOf(root) ?? "A table",
      rows: page.metabaseRowCount(root),
    };
  });
  return { metabaseTables };
}
