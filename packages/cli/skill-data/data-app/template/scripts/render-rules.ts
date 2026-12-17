import type { ViewFacts, ViewName } from "./page-facts";
import { bareMoney } from "./render/bare-money";
import { blank } from "./render/blank";
import { boxedWall } from "./render/boxed-wall";
import { cardLists } from "./render/card-lists";
import { cardEdge, emptyCard, mixedGutters, sparseCard } from "./render/card-space";
import { chartError } from "./render/chart-error";
import { crowdedAxis } from "./render/crowded-axis";
import { denseCards } from "./render/dense-cards";
import { emptyStart } from "./render/empty-start";
import { flatChart } from "./render/flat-chart";
import { lowContrast } from "./render/low-contrast";
import { noRange } from "./render/no-range";
import { overflow } from "./render/overflow";
import { partialPeriod } from "./render/partial-period";
import type { RenderSettings } from "./render/rule";
import { stuck } from "./render/stuck";
import { tallFigure } from "./render/tall-figure";

const RULES = [
  blank,
  overflow,
  crowdedAxis,
  flatChart,
  cardLists,
  tallFigure,
  denseCards,
  boxedWall,
  emptyStart,
  chartError,
  stuck,
  bareMoney,
  partialPeriod,
  noRange,
  lowContrast,
  emptyCard,
  cardEdge,
  mixedGutters,
  sparseCard,
] as const;

type RuleName = (typeof RULES)[number]["name"];

interface RenderFinding {
  view: ViewName;
  rule: RuleName;
  message: string;
  fix: string;
}

// A finding both views give with the same message is said once, by the desktop, unless it is
// about width.
export function checkRender(views: ViewFacts[], settings: RenderSettings): RenderFinding[] {
  const findings = views.flatMap((facts) =>
    RULES.flatMap((rule) =>
      rule.check(facts, settings).map(
        (message): RenderFinding => ({
          view: facts.view,
          rule: rule.name,
          message,
          fix: rule.fix,
        }),
      ),
    ),
  );
  // A finding both views give is said once; an overflow is said for each view it runs past.
  const said = new Set<string>();
  return findings.filter((finding) => {
    const key = `${finding.rule} ${finding.message}`;
    const repeated = said.has(key);
    said.add(key);
    return finding.rule === "overflow" || !repeated;
  });
}

export function formatRenderFinding({ view, rule, message, fix }: RenderFinding): string {
  return `FAIL ${rule} ${view} ${message} Fix: ${fix}.`;
}
