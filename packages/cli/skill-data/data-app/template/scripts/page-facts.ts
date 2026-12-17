// What `npm run check:render` reads in the page: `collectFacts` runs there, through Playwright,
// after `pageScript` installs the helpers (scripts/render/page.ts) and each rule's facts. Each rule
// reads its facts beside its judgement, in scripts/render/.
import { bodyTextFacts } from "./render/chart-error";
import { legendFacts } from "./render/legend-truncated";
import { textPairFacts } from "./render/low-contrast";
import { metabaseTableFacts } from "./render/metabase-tables";
import { overflowFacts } from "./render/overflow";
import { PAGE_HELPERS } from "./render/page";
import type { PageHelpers } from "./render/page";
import { listFacts } from "./render/pager";
import { periodFacts } from "./render/partial-period";
import { loadingFacts } from "./render/stuck";

export type ViewName = "desktop" | "mobile";

export interface CollectArgs {
  view: ViewName;
  listMax: number;
}

// Each rule's facts, by the name `collectFacts` reads them under in the page.
const FACTS = {
  overflowFacts,
  bodyTextFacts,
  loadingFacts,
  listFacts,
  metabaseTableFacts,
  legendFacts,
  periodFacts,
  textPairFacts,
};

declare global {
  // Set on the page's global by `pageScript`.
  var dataAppPage: PageHelpers;
  var dataAppFacts: typeof FACTS;
}

// What the page runs before its own scripts: tsx names every function it compiles through a
// `__name` helper the page lacks, and an init script's own declarations stay in its scope, so the
// stub, each helper and each rule's facts are set on the page's global.
export function pageScript(): string {
  const helpers = Object.entries(PAGE_HELPERS).map(
    ([name, helper]) => `globalThis.${name} = ${String(helper)};`,
  );
  const facts = Object.entries(FACTS).map(([name, collect]) => `${name}: ${String(collect)}`);
  return [
    "globalThis.__name = (target) => target;",
    ...helpers,
    `globalThis.dataAppPage = { ${Object.keys(PAGE_HELPERS).join(", ")} };`,
    `globalThis.dataAppFacts = { ${facts.join(", ")} };`,
  ].join("\n");
}

// Runs in the page, so it reaches only its own body and what `pageScript` set. Positions are from
// the page's top; colors are `#rrggbb`.
export function collectFacts({ view, listMax }: CollectArgs) {
  const page = globalThis.dataAppPage;
  const facts = globalThis.dataAppFacts;
  return {
    view,
    ...facts.overflowFacts(page),
    ...facts.bodyTextFacts(),
    ...facts.loadingFacts(page),
    ...facts.listFacts(page, listMax),
    ...facts.metabaseTableFacts(page),
    ...facts.legendFacts(page),
    ...facts.periodFacts(page),
    ...facts.textPairFacts(page),
  };
}

export type ViewFacts = ReturnType<typeof collectFacts>;
