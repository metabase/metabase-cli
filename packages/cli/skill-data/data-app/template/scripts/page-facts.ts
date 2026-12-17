import { appFacts } from "./render/blank";
import { cardListFacts } from "./render/card-lists";
import { cardSpaceFacts } from "./render/card-space";
import { cardWallFacts } from "./render/card-walls";
import { errorTextFacts } from "./render/chart-error";
import { firstScreenFacts } from "./render/empty-start";
import { chartFacts } from "./render/charts";
import { textPairFacts } from "./render/low-contrast";
import { metabaseTableFacts } from "./render/metabase-tables";
import { rangeFacts } from "./render/no-range";
import { overflowFacts } from "./render/overflow";
import { PAGE_HELPERS } from "./render/page";
import type { PageHelpers } from "./render/page";
import { periodFacts } from "./render/partial-period";
import { figureFacts } from "./render/tall-figure";
import { loadingFacts } from "./render/stuck";

export type ViewName = "desktop" | "mobile";

export interface CollectArgs {
  view: ViewName;
}

const FACTS = {
  appFacts,
  overflowFacts,
  chartFacts,
  errorTextFacts,
  loadingFacts,
  metabaseTableFacts,
  cardListFacts,
  cardWallFacts,
  figureFacts,
  firstScreenFacts,
  periodFacts,
  rangeFacts,
  textPairFacts,
  cardSpaceFacts,
};

declare global {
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

// Runs in the page, so it reaches only its own body and what `pageScript` set.
export function collectFacts({ view }: CollectArgs) {
  const page = globalThis.dataAppPage;
  const facts = globalThis.dataAppFacts;
  return {
    view,
    ...facts.appFacts(page),
    ...facts.overflowFacts(page),
    ...facts.chartFacts(page),
    ...facts.errorTextFacts(page),
    ...facts.loadingFacts(page),
    ...facts.metabaseTableFacts(page),
    ...facts.cardListFacts(page),
    ...facts.cardWallFacts(page),
    ...facts.figureFacts(page),
    ...facts.firstScreenFacts(page),
    ...facts.periodFacts(page),
    ...facts.rangeFacts(page),
    ...facts.textPairFacts(page),
    ...facts.cardSpaceFacts(page),
  };
}

export type ViewFacts = ReturnType<typeof collectFacts>;
