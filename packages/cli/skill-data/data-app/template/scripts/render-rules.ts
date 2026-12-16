import { isPeriodUnit, lastCompleteDay, lastDayOfBucket } from "../src/kit/periods";
import { APCA_TEXT_MIN, apcaContrast, contrast } from "../src/kit/tokens";
import type { Tokens } from "../src/kit/tokens";
import type { ViewFacts, ViewName } from "./page-facts";

// The rules `npm run check:render` holds the rendered page to, as plain functions over the facts
// scripts/page-facts.ts collects in it.

const FIX = {
  overflow:
    "give the element's grid or flex parent `min-width: 0`, size it with fr, %, `minmax(0, …)` or max-width rather than a fixed width, let its prose wrap, or scroll a wide table inside its own region with `overflow-x: auto`",
  "chart-error":
    "fix the question the panel runs (its name, its columns, its runtime clauses) and the `dimensions` its chart settings name",
  stuck: "render the hook's `error`, and check its `enabled` is ever true",
  pager:
    "page the list at 10 rows with its count, or `limit` the question; a Metabase table shows at most 10 rows, its question `limit`ed",
  "legend-truncated":
    "give a pie or a donut a card at least about 520px wide, beside a narrow chart rather than a table, or draw it as a `row` chart when its labels are long",
  "partial-period":
    "open on the last whole period: build the choices with `completeWindow` or `resolveRange` (`src/kit/periods.ts`) and default to the last; a trend's question keeps to `range.trend`'s whole buckets (`between` its `firstBucket` and `lastDay`), not the range's days; a period control spreads `windowAttributes({ end, lastDate, unit })` on its element",
  "low-contrast":
    "a filled button's label takes `var(--app-on-primary)`; text on a tint takes the ink; muted text stays on the surface",
} as const;

type RenderRule = keyof typeof FIX;

interface RenderFinding {
  view: ViewName;
  rule: RenderRule;
  message: string;
}

type Item<K extends keyof ViewFacts> = ViewFacts[K] extends (infer T)[] ? T : never;
type Emitted = [RenderRule, string][];

// A page of a list the app draws: more rows than this make its card run on.
export const LIST_PAGE_SIZE = 10;
// More rows than this in a list the app draws with no pager, such as a receipt's lines, run on past
// a screen.
const UNPAGED_LIST_MAX = 25;
// More rows than this in a Metabase table make its card a spreadsheet.
const METABASE_TABLE_ROWS_MAX = 10;
// Playwright's `response.ok()`: a 2xx status.
const HTTP_OK_MIN = 200;
const HTTP_OK_END = 300;
// WCAG 2's floors: 4.5:1 for text, 3:1 for large text.
const TEXT_CONTRAST_MIN = 4.5;
const LARGE_TEXT_CONTRAST_MIN = 3;

const ERROR_TEXTS = [
  "Question not found",
  "There was a problem with your question",
  "Something's gone wrong",
  "couldn't load",
  "didn't load",
  // Metabase's prompt for a chart it can't place: `chartSettings`' `dimensions` name no column.
  "Which fields do you want to use",
  "Which columns do you want to use",
  // Metabase's empty native editor: the card has no query it can run.
  "To run your code",
];

function contrastFloor(pair: Item<"textPairs">): number {
  return pair.large ? LARGE_TEXT_CONTRAST_MIN : TEXT_CONTRAST_MIN;
}

// Text in `color` on `background`, both `#rrggbb`.
interface ColorPair {
  color: string;
  background: string;
}

// The look's labels on the brand's fills. The brand fills them exactly, under whichever label
// reads best, so that label may fall under APCA's floor; WCAG 2's ratio still holds it.
export function brandPairs(tokens: Tokens): ColorPair[] {
  return [
    [tokens.onPrimary, tokens.primary],
    [tokens.onPrimary, tokens.primaryHover],
    [tokens.onAccent, tokens.accent],
    [tokens.onMark, tokens.mark],
  ].map(([color, background]) => ({
    color: color.toLowerCase(),
    background: background.toLowerCase(),
  }));
}

function isBrandPair(pair: ColorPair, brand: ColorPair[]): boolean {
  return brand.some(
    (own) =>
      own.color === pair.color.toLowerCase() && own.background === pair.background.toLowerCase(),
  );
}

// Why a text's color pair fails, or null when it reads.
function contrastShortfall(pair: Item<"textPairs">, brand: ColorPair[]): string | null {
  const ratio = contrast(pair.color, pair.background);
  const floor = contrastFloor(pair);
  if (ratio < floor) {
    return `${Math.floor(ratio * 10) / 10}:1, under ${floor}:1`;
  }
  const lightness = apcaContrast(pair.color, pair.background);
  if (lightness < APCA_TEXT_MIN && !isBrandPair(pair, brand)) {
    return `${Math.round(ratio * 10) / 10}:1, but its lightness contrast is Lc ${Math.round(lightness)}, under Lc ${APCA_TEXT_MIN}`;
  }
  return null;
}

function quoted(text: string): string {
  const short = text.length > 60 ? `${text.slice(0, 57)}…` : text;
  return `"${short}"`;
}

function quotedList(texts: string[], count: number): string {
  return texts.slice(0, count).map(quoted).join(", ");
}

function emit(rule: RenderRule, message: string): Emitted {
  return [[rule, message]];
}

function when(condition: boolean, rule: RenderRule, message: string): Emitted {
  return condition ? emit(rule, message) : [];
}

// Each check in the order its findings print.
const CHECKS: ((facts: ViewFacts, brand: ColorPair[]) => Emitted)[] = [
  ({ pageWidth, viewportWidth, overflowing }) => {
    const at = quotedList(overflowing, 3);
    if (pageWidth > viewportWidth + 1) {
      const what = overflowing.length > 0 ? `, at ${at}` : "";
      return [
        ["overflow", `The page is ${pageWidth}px wide in a ${viewportWidth}px viewport${what}.`],
      ];
    }
    return when(overflowing.length > 0, "overflow", `Runs past the right edge: ${at}.`);
  },
  ({ bodyText }) => {
    const errors = ERROR_TEXTS.filter((text) => bodyText.includes(text));
    return when(
      errors.length > 0,
      "chart-error",
      `The page shows ${errors.map(quoted).join(", ")}.`,
    );
  },
  ({ loading }) =>
    when(
      loading > 0,
      "stuck",
      `${loading} region${loading === 1 ? " is" : "s are"} still loading once the page settled.`,
    ),
  ({ lists }) =>
    lists.flatMap((list) =>
      list.paged
        ? when(
            list.rows > LIST_PAGE_SIZE,
            "pager",
            `${quoted(list.label)} shows ${list.rows} rows a page, past ${LIST_PAGE_SIZE}.`,
          )
        : when(
            list.rows > UNPAGED_LIST_MAX,
            "pager",
            `${quoted(list.label)} lists ${list.rows} rows with no pager.`,
          ),
    ),
  ({ metabaseTables }) =>
    metabaseTables.flatMap((table) =>
      when(
        table.rows > METABASE_TABLE_ROWS_MAX,
        "pager",
        `Metabase's table ${quoted(table.label)} shows ${table.rows} rows, past ${METABASE_TABLE_ROWS_MAX}.`,
      ),
    ),
  ({ legends }) =>
    legends.flatMap((legend) =>
      when(
        legend.truncated.length > 0,
        "legend-truncated",
        `${quoted(legend.chart)} cuts its legend short: ${quotedList(legend.truncated, 3)}.`,
      ),
    ),
  ({ windows }) =>
    windows.flatMap((window) => {
      const lastDay = lastCompleteDay(window.lastDate);
      if (lastDay !== null && window.end > lastDay) {
        return emit(
          "partial-period",
          `${quoted(window.label)} runs through ${window.end}, but the data ends at ${window.lastDate}: its last period holds only part of it.`,
        );
      }
      const { unit } = window;
      const bucketLast =
        unit !== null && isPeriodUnit(unit) ? lastDayOfBucket(window.end, unit) : null;
      return when(
        bucketLast !== null && bucketLast > window.end,
        "partial-period",
        `${quoted(window.label)} ends on ${window.end}, partway through its last ${unit} (to ${bucketLast}): its last point holds only part of one.`,
      );
    }),
  ({ textPairs }, brand) => {
    const failing = textPairs.filter((pair) => contrastShortfall(pair, brand) !== null);
    const keyOf = (pair: Item<"textPairs">) =>
      `${pair.color} ${pair.background} ${contrastFloor(pair)}`;
    return [...new Set(failing.map(keyOf))].flatMap((key) => {
      const pairs = failing.filter((pair) => keyOf(pair) === key);
      const [first] = pairs;
      const shortfall = contrastShortfall(first, brand);
      const count = pairs.length > 1 ? ` (×${pairs.length})` : "";
      return shortfall === null
        ? []
        : emit(
            "low-contrast",
            `${quoted(first.label)}${count} is ${first.color} on ${first.background}: ${shortfall}.`,
          );
    });
  },
];

// The findings of both views, with `brand` the look's labels on its brand (`brandPairs`). A rule
// the desktop and the phone both break is said once, by the desktop, unless it is about width.
export function checkRender(views: ViewFacts[], brand: ColorPair[]): RenderFinding[] {
  const findings = views.flatMap((facts) =>
    CHECKS.flatMap((check) => check(facts, brand)).map(
      ([rule, message]): RenderFinding => ({ view: facts.view, rule, message }),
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

export function formatRenderFinding({ view, rule, message }: RenderFinding): string {
  return `FAIL ${rule} ${view} ${message} Fix: ${FIX[rule]}.`;
}
