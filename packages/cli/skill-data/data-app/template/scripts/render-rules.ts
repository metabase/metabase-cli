import { lastCompleteDay } from "../src/kit/periods";
import { APCA_TEXT_MIN, apcaContrast, contrast, toOklch } from "../src/kit/tokens";
import { INTERNAL_PLAYBOOKS } from "./brief";
import type { PlaybookName } from "./brief";
import type { ViewFacts, ViewName } from "./page-facts";

// The rules `npm run check:render` holds the rendered page to, as plain functions over the facts
// scripts/page-facts.ts collects in it.

const FIX = {
  overflow:
    "give the element's grid or flex parent `min-width: 0`, let its prose wrap, or scroll a wide table inside its own region with `overflow-x: auto`",
  "chart-color":
    "a series the look doesn't color usually means `chartSettings`' `measure` (or `series`) names no result column: use the aggregation's `name`, or give the chart its settings",
  "axis-title":
    "pass `xTitle` and `yTitle` in words to `chartSettings`, `scatterSettings` or `boxplotSettings`",
  "chart-error":
    "fix the question the panel runs (its name, its columns, its runtime clauses) and the `dimensions` its chart settings name",
  stuck: "render the hook's `error`, and check its `enabled` is ever true",
  pager:
    "page the list at 10 to 25 rows with its count (`DataTable` and `Pager` do), or `limit` the question; a Metabase table on a page that reports shows at most 10 rows, its question `limit`ed",
  "tables-last":
    "move the table under the charts: a page that reports leads with its charts, and only a ranked table paired with a chart in its subject's section sits among them",
  "dark-panel":
    "lay the panel on the page's surface, as the other panes are (`Panel` and `ChartCard` do): a panel never sits on a fill darker than the page, and the tint (`bg-brand-subtle`) marks only a picked row or a checked state",
  "no-colour":
    "carry the look's color into the app's own UI with at least one of: a category marker from `tokens.charts` beside each row, a status chip toned by `toneFor`, the one filled button, or the accent on the picked row; a tint alone is too pale to count",
  "table-clipped":
    "give a Metabase table's card the height of every row its question's `limit` lets through (a `Chart` sized `{ tableRows: n }` does), or `limit` the question to the rows the card holds; leave its header cells to Metabase",
  "legend-truncated":
    "give a pie or a donut a card at least about 520px wide, beside a narrow chart rather than a table, or draw it as a `row` chart when its labels are long",
  "loud-bar":
    "lay the top bar on the page's surface with a hairline under it, the accent only in the app's mark (`AppShell` does): never a full-width saturated fill",
  "blank-mark":
    "draw the app's mark as an inline SVG glyph of the data's subject (a cup, a box) on the mark's fill (`AppShell`'s `mark` does)",
  "missing-picker":
    "put a period control on the top bar's right, in `AppShell`'s `period`: a `RangeBar` of date ranges, or a `PeriodPicker` for one period at a time",
  "partial-period":
    "open on the last whole period: build the choices with `completeWindow` or `resolveRange` (`src/kit/periods.ts`), default to the last, and hand the period part the data's last date (`PeriodPicker`'s and `RangeBar`'s `lastDate`, a trend `Chart`'s `window`); a control of your own spreads `windowAttributes({ end, lastDate })` on its element",
  "low-contrast":
    "a filled button's label takes `var(--app-on-primary)`; text on a tint takes the ink; muted text stays on the surface",
  "bare-money":
    'format a column of money as money: `column_settings: moneyColumns(["net_amount"], "USD")` from `src/kit/charts.ts`, beside its `"table.columns"`, puts the symbol in every cell',
  "crowded-bubbles":
    "drop the dot size, or keep the size only for 15 points or fewer, such as the top 10",
  "blank-icon-button":
    'draw the icon as an inline SVG in `currentColor`, such as a 16px chevron: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>` (next: `M6 3.5 10.5 8 6 12.5`), and name the button with `aria-label`',
} as const;

type RenderRule = keyof typeof FIX;

interface RenderFinding {
  view: ViewName;
  rule: RenderRule;
  message: string;
}

type Item<K extends keyof ViewFacts> = ViewFacts[K] extends (infer T)[] ? T : never;
type Emitted = [RenderRule, string][];

// OKLCH chroma from which a color reads as a hue, not an ink or a grey.
const HUE_CHROMA_MIN = 0.06;
// Pixels a table's rows may run past its card before a row shows cut.
const CLIP_MAX = 4;
// A bar this wide spans the page, and from this chroma its fill is saturated.
const BAR_MIN_WIDTH = 600;
const BAR_CHROMA_MAX = 0.08;
// Under this lightness and chroma an app's mark reads as a black square.
const MARK_BLACK_LIGHTNESS = 0.25;
const MARK_BLACK_CHROMA = 0.03;
// Past this many points, a scatter's bubbles cover each other.
const BUBBLE_POINTS_MAX = 15;
// OKLCH lightness a panel may sit under the ground behind it, and the ground under which a look is
// dark and a darker panel is its lift, not a weight.
const PANEL_DARKER_MAX = 0.06;
const LIGHT_GROUND_MIN = 0.5;
// A story fills its cards and slides whole by design.
const FILLED_PLAYBOOKS: ReadonlySet<PlaybookName> = new Set(["story-cards", "deck", "long-read"]);
// More rows than this in a list the app draws itself, with no pager, runs on past a screen.
export const LIST_PAGE_MAX = 25;
// More rows than this in a Metabase table on a page that reports make its card a spreadsheet.
const METABASE_TABLE_ROWS_MAX = 10;
// WCAG 2's floors: 4.5:1 for text, 3:1 for large text.
const TEXT_CONTRAST_MIN = 4.5;
const LARGE_TEXT_CONTRAST_MIN = 3;
// Cards whose tops are this close sit in one row.
const ROW_TOLERANCE = 8;
// A page with fewer charts than this has no charts for a table to come after.
const TABLES_LAST_MIN_CHARTS = 2;
// A color this saturated is a series color; greys, axes and gridlines sit below it. Lighter than
// the range is a tint or a hover fill; darker is ink.
const SERIES_SATURATION_MIN = 0.25;
const SERIES_LIGHTNESS_MIN = 0.15;
const SERIES_LIGHTNESS_MAX = 0.9;
// Colors closer than this per channel are the same token, rounded on its way through the SDK.
const SAME_COLOR_DISTANCE = 12;
// Metabase draws a series' hover, trend line and area fill as a tint or shade of its color: a mix
// toward white or black by up to this much is still the token.
const MIX_MAX = 0.9;
const MIX_STEP = 0.05;
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];

// A column title that names an amount of money, unless it is a count or a rate ("Sales count",
// "Discount rate") or says its currency ("Net revenue ($)", "Amount (EUR)"); and a cell that is a
// number and nothing else.
const MONEY_TITLE =
  /\b(?:revenue|sales|amount|price|cost|costs|spend|spent|margin|profit|budget|paid|payment|fee|fees|salary|income|expense|expenses|refund|discount)\b/i;
const COUNT_TITLE =
  /\b(?:orders|items|units|count|quantity|qty|number|customers|reviews|requests|rate|percent|share|ratio)\b|%|#/i;
const CURRENCY_MARK = /[$€£¥₹₩₪₫]|\([A-Z]{3}\)/;
const EMPTY_CELL = /^<[a-z]+>$/;
const BARE_NUMBER = /^[−-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^[−-]?\d+(?:\.\d+)?$/;

const DEFAULT_AXIS_TITLE =
  /^(?:Count|Sum of .+|Average of .+|Distinct values of .+|Cumulative .+|.+: (?:Minute|Hour|Day|Week|Month|Quarter|Year|Hour of day|Day of week)|.+ → .+)$/;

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

// `#rrggbb` as its red, green and blue, 0 to 255.
function parseHex(color: string): number[] | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color.trim());
  return match === null ? null : [match[1], match[2], match[3]].map((hex) => parseInt(hex, 16));
}

function isSeriesColor(rgb: number[]): boolean {
  const max = Math.max(...rgb) / 255;
  const min = Math.min(...rgb) / 255;
  const lightness = (max + min) / 2;
  if (lightness < SERIES_LIGHTNESS_MIN || lightness > SERIES_LIGHTNESS_MAX || max === min) {
    return false;
  }
  return (max - min) / (1 - Math.abs(2 * lightness - 1)) >= SERIES_SATURATION_MIN;
}

function isTintOrShade(color: number[], token: number[]): boolean {
  const near = (to: number[], amount: number) =>
    token.every(
      (channel, at) =>
        Math.abs(color[at] - (channel + (to[at] - channel) * amount)) <= SAME_COLOR_DISTANCE,
    );
  for (let amount = 0; amount <= MIX_MAX; amount += MIX_STEP) {
    if (near(WHITE, amount) || near(BLACK, amount)) {
      return true;
    }
  }
  return false;
}

// Every `#rrggbb` string anywhere in the app's tokens: the look's colors, its chart colors, its
// tones and hues.
export function tokenPalette(value: unknown): string[] {
  if (typeof value === "string") {
    return parseHex(value) === null ? [] : [value.toLowerCase()];
  }
  if (Array.isArray(value)) {
    return value.flatMap(tokenPalette);
  }
  if (typeof value === "object" && value !== null) {
    return Object.values(value).flatMap(tokenPalette);
  }
  return [];
}

// The titles of a Metabase table's columns that name money while every filled cell shows a bare
// number, each with its first cell. `textOf` names an empty cell by its tag.
function bareMoneyColumns(table: Item<"metabaseTables">): string[] {
  return table.columnTexts.flatMap(({ title, cells }) => {
    const filled = cells.map((cell) => cell.trim()).filter((cell) => !EMPTY_CELL.test(cell));
    const money = MONEY_TITLE.test(title) && !COUNT_TITLE.test(title) && !CURRENCY_MARK.test(title);
    const bare = filled.length > 0 && filled.every((cell) => BARE_NUMBER.test(cell));
    return money && bare ? [`${quoted(title)} (${quoted(filled[0])})`] : [];
  });
}

function contrastFloor(pair: Item<"textPairs">): number {
  return pair.large ? LARGE_TEXT_CONTRAST_MIN : TEXT_CONTRAST_MIN;
}

// Why a text's color pair fails, or null when it reads.
function contrastShortfall(pair: Item<"textPairs">): string | null {
  const ratio = contrast(pair.color, pair.background);
  const floor = contrastFloor(pair);
  if (ratio < floor) {
    return `${Math.floor(ratio * 10) / 10}:1, under ${floor}:1`;
  }
  const lightness = apcaContrast(pair.color, pair.background);
  if (lightness < APCA_TEXT_MIN) {
    return `${Math.round(ratio * 10) / 10}:1, but its lightness contrast is Lc ${Math.round(lightness)}, under Lc ${APCA_TEXT_MIN}`;
  }
  return null;
}

function sideBySide(a: Item<"regions">, b: Item<"regions">): boolean {
  const apart = a.cellRight <= b.cellLeft + 1 || b.cellRight <= a.cellLeft + 1;
  return apart && Math.abs(a.cellTop - b.cellTop) <= ROW_TOLERANCE;
}

function px(value: number): string {
  return `${Math.round(value).toLocaleString("en-US")}px`;
}

function quoted(text: string): string {
  const short = text.length > 60 ? `${text.slice(0, 57)}…` : text;
  return `"${short}"`;
}

function quotedList(texts: string[], count: number): string {
  return texts.slice(0, count).map(quoted).join(", ");
}

function chartName(chart: Item<"charts"> | Item<"bubbles">): string {
  return chart.title === null ? "A chart outside a panel" : quoted(chart.title);
}

function emit(rule: RenderRule, message: string): Emitted {
  return [[rule, message]];
}

function when(condition: boolean, rule: RenderRule, message: string): Emitted {
  return condition ? emit(rule, message) : [];
}

interface Context {
  palette: number[][];
  reports: boolean;
  monitor: boolean;
  filled: boolean;
}

// Each check in the order its findings print.
const CHECKS: ((facts: ViewFacts, context: Context) => Emitted)[] = [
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
  ({ charts }, { palette }) =>
    charts.flatMap((chart) => {
      const foreign = chart.colors.filter((color) => {
        const rgb = parseHex(color);
        return (
          rgb !== null && isSeriesColor(rgb) && !palette.some((token) => isTintOrShade(rgb, token))
        );
      });
      const defaults = [
        ...new Set(chart.texts.filter((text) => DEFAULT_AXIS_TITLE.test(text.trim()))),
      ];
      return [
        ...when(
          foreign.length > 0,
          "chart-color",
          `${chartName(chart)} draws ${[...new Set(foreign.map((color) => color.toLowerCase()))].join(", ")}, a color the look doesn't hold.`,
        ),
        ...when(
          defaults.length > 0,
          "axis-title",
          `${chartName(chart)} shows Metabase's own ${defaults.map(quoted).join(", ")}.`,
        ),
      ];
    }),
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
      when(
        list.rows > LIST_PAGE_MAX && !list.paged,
        "pager",
        `${quoted(list.label)} lists ${list.rows} rows with no pager.`,
      ),
    ),
  ({ metabaseTables }, { reports }) =>
    metabaseTables.flatMap((table) => {
      const name = `Metabase's table ${quoted(table.label)}`;
      const bareMoney = bareMoneyColumns(table);
      return [
        ...when(
          reports && table.rows > METABASE_TABLE_ROWS_MAX,
          "pager",
          `${name} shows ${table.rows} rows, past ${METABASE_TABLE_ROWS_MAX}.`,
        ),
        ...when(
          bareMoney.length > 0,
          "bare-money",
          `${name} shows money as bare numbers: ${bareMoney.join(", ")}.`,
        ),
      ];
    }),
  ({ regions }, { reports }) => {
    const charts = regions.filter((region) => region.kind === "chart");
    if (!reports || charts.length < TABLES_LAST_MIN_CHARTS) {
      return [];
    }
    const chartsEnd = Math.max(...charts.map((chart) => chart.bottom));
    return regions
      .filter((region) => region.kind === "table")
      .flatMap((table) => {
        const paired = charts.some(
          (chart) =>
            sideBySide(table, chart) || (table.section !== null && chart.section === table.section),
        );
        return when(
          !paired && table.top < chartsEnd - 1,
          "tables-last",
          `${quoted(table.label)} starts at ${px(table.top)}, above charts that end at ${px(chartsEnd)}.`,
        );
      });
  },
  ({ panels }, { filled }) =>
    panels.flatMap((panel) => {
      const ground = toOklch(panel.backdrop).l;
      return when(
        !filled && ground >= LIGHT_GROUND_MIN && ground - toOklch(panel.color).l > PANEL_DARKER_MAX,
        "dark-panel",
        `${quoted(panel.label)} sits on ${panel.color}, darker than the ${panel.backdrop} behind it.`,
      );
    }),
  ({ uiColors }) =>
    when(
      !uiColors.some((color) => toOklch(color).c >= HUE_CHROMA_MIN),
      "no-colour",
      `The app's own UI shows no color: its ${uiColors.length} backgrounds, borders and texts outside Metabase's components and the charts are all ink or grey.`,
    ),
  ({ clips }) =>
    clips.flatMap((clip) =>
      when(
        clip.hidden > CLIP_MAX,
        "table-clipped",
        `${quoted(clip.label)} runs ${Math.round(clip.hidden)}px past its card, so its last row shows cut.`,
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
  ({ bars }, { filled }) =>
    bars.flatMap((bar) =>
      when(
        !filled && bar.width >= BAR_MIN_WIDTH && toOklch(bar.color).c >= BAR_CHROMA_MAX,
        "loud-bar",
        `The bar ${quoted(bar.label)} fills ${bar.width}px with ${bar.color}.`,
      ),
    ),
  ({ blankButtons }) =>
    when(
      blankButtons.length > 0,
      "blank-icon-button",
      `Buttons that draw nothing: ${quotedList([...new Set(blankButtons)], 4)}.`,
    ),
  ({ bubbles }) =>
    bubbles.flatMap((chart) =>
      when(
        chart.points > BUBBLE_POINTS_MAX,
        "crowded-bubbles",
        `${chartName(chart)} sizes ${chart.points} points by a column, so the bubbles cover each other.`,
      ),
    ),
  ({ periodNamed, periodControl }, { monitor }) =>
    periodNamed === null
      ? []
      : when(
          monitor && !periodControl,
          "missing-picker",
          `The figures are for ${quoted(periodNamed)}, but the top bar holds no range bar or period picker.`,
        ),
  ({ windows, periodNamed }, { monitor }) => [
    ...windows.flatMap((window) => {
      const lastDay = lastCompleteDay(window.lastDate);
      return when(
        lastDay !== null && window.end > lastDay,
        "partial-period",
        `${quoted(window.label)} runs through ${window.end}, but the data ends at ${window.lastDate}: its last period holds only part of it.`,
      );
    }),
    ...(periodNamed === null
      ? []
      : when(
          monitor && windows.length === 0,
          "partial-period",
          `The figures are for ${quoted(periodNamed)}, but no period part says the window it shows, so a partial last period can't be ruled out.`,
        )),
  ],
  ({ marks }) =>
    marks.flatMap((mark) => {
      const { l, c } = toOklch(mark.color);
      const black = l < MARK_BLACK_LIGHTNESS && c < MARK_BLACK_CHROMA;
      const what = [mark.draws ? null : "empty", black ? "near-black" : null]
        .filter((word) => word !== null)
        .join(" and ");
      return when(
        !mark.draws || black,
        "blank-mark",
        `The mark beside ${quoted(mark.label)} is ${what}: ${mark.color}.`,
      );
    }),
  ({ textPairs }) => {
    const failing = textPairs.filter((pair) => contrastShortfall(pair) !== null);
    const keyOf = (pair: Item<"textPairs">) =>
      `${pair.color} ${pair.background} ${contrastFloor(pair)}`;
    return [...new Set(failing.map(keyOf))].flatMap((key) => {
      const pairs = failing.filter((pair) => keyOf(pair) === key);
      const [first] = pairs;
      const shortfall = contrastShortfall(first);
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

// The findings of both views. A rule the desktop and the phone both break is said once, by the
// desktop, unless it is about width. `playbook` is the one BRIEF.md names: an internal app's table
// may lead, a story fills its panels, and only a monitor's figures ask for a period picker.
export function checkRender(
  views: ViewFacts[],
  tokens: unknown,
  playbook: PlaybookName | null,
): RenderFinding[] {
  const context: Context = {
    palette: tokenPalette(tokens).flatMap((color) => {
      const rgb = parseHex(color);
      return rgb === null ? [] : [rgb];
    }),
    reports: playbook === null || !INTERNAL_PLAYBOOKS.includes(playbook),
    monitor: playbook === "monitor",
    filled: playbook !== null && FILLED_PLAYBOOKS.has(playbook),
  };
  const findings = views.flatMap((facts) =>
    CHECKS.flatMap((check) => check(facts, context)).map(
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

export function formatRenderFinding({ view, rule, message }: RenderFinding): string {
  return `FAIL ${rule} ${view} ${message} Fix: ${FIX[rule]}.`;
}
