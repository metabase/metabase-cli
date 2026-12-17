import type { ViewFacts, ViewName } from "./page-facts";
import { chartError } from "./render/chart-error";
import { legendTruncated } from "./render/legend-truncated";
import type { ColorPair } from "./render/low-contrast";
import { lowContrast } from "./render/low-contrast";
import { overflow } from "./render/overflow";
import { pager } from "./render/pager";
import { partialPeriod } from "./render/partial-period";
import { stuck } from "./render/stuck";

// Playwright's `response.ok()`: a 2xx status.
const HTTP_OK_MIN = 200;
const HTTP_OK_END = 300;

// The rules `npm run check:render` holds the rendered page to, each in scripts/render/ beside the
// facts it reads, in the order their findings print.
const RULES = [
  overflow,
  chartError,
  stuck,
  pager,
  legendTruncated,
  partialPeriod,
  lowContrast,
] as const;

type RuleName = (typeof RULES)[number]["name"];

interface RenderFinding {
  view: ViewName;
  rule: RuleName;
  message: string;
  fix: string;
}

// The findings of both views, with `brand` the look's labels on its brand (`brandPairs`). A rule
// the desktop and the phone both break is said once, by the desktop, unless it is about width.
export function checkRender(views: ViewFacts[], brand: ColorPair[]): RenderFinding[] {
  const findings = views.flatMap((facts) =>
    RULES.flatMap((rule) =>
      rule.check(facts, { brand }).map(
        (message): RenderFinding => ({
          view: facts.view,
          rule: rule.name,
          message,
          fix: rule.fix,
        }),
      ),
    ),
  );
  return findings.filter(
    (finding, index) =>
      finding.rule === "overflow" ||
      findings.findIndex(
        (other) => other.rule === finding.rule && other.message === finding.message,
      ) === index,
  );
}

// Why the page the preview answered isn't the app's: an HTTP error, such as a 404 from a server
// that isn't this app's preview. Null for a page to read.
export function pageRefusal(status: number): string | null {
  return status >= HTTP_OK_MIN && status < HTTP_OK_END ? null : `it answered HTTP ${status}`;
}

export function formatRenderFinding({ view, rule, message, fix }: RenderFinding): string {
  return `FAIL ${rule} ${view} ${message} Fix: ${fix}.`;
}
