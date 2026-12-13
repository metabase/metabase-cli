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
    "page the list at 10 to 25 rows with its count, or `limit` the question; a Metabase table on a page that reports shows at most 10 rows, its question `limit`ed",
  "cell-wrap":
    'keep a figure, a date and a header on one line: `white-space: nowrap`, a short date ("Dec 7") or an age ("4 days"), and fold a column into the identity cell when the rest no longer fit',
  "row-height":
    "keep a row to two lines, about 56px: the name on one line, ending in an ellipsis with its full text in `title`, over one 13px detail line, in 10px × 12px cell padding",
  "column-budget":
    "show at most 4 data columns at 1440px and 2 at 390px: fold codes, places and dates into the identity cell's detail line, leave the rest to the record, and hide what a phone can't fit; in a Metabase table, pick them with `\"table.columns\": tableColumns(shown, hidden)` from `src/kit/charts.ts`, and on a phone (`useNarrow`) move the rest to `hidden`",
  "bare-action":
    "draw the main verb framed and the second as a ghost, both in neutral ink and 32px high (Approve framed, Reject ghost); green and red mark a chip or a dot, never a button's label",
  "tables-last":
    "move the table under the charts: a page that reports leads with its charts, and only a ranked table paired with a chart in its subject's section sits among them",
  "pair-heights":
    "give the cards of a row one height (the row's grid stretches them, the charts in them at one height), and on a monitor put two charts of different kinds in each section, side by side",
  "dark-panel":
    "lay the panel on the page's surface, a card in `var(--app-surface)` with the border or shadow of the other panes: a panel never sits on a fill darker than the page, and the tint (`var(--app-accent-subtle)`) marks only a picked row or a checked state",
  "flat-list":
    "put the list in a card like the other panes, bordered or shadowed, each row a `<button>` with `cursor: pointer`, a hover tint under `(hover: hover)` and a focus ring, the picked one filled with `var(--app-accent-subtle)` at the row's radius and marked `aria-selected` or `aria-current`",
  "no-colour":
    "carry the look's color into the app's own UI with at least one of: a marker in the chart series (`tokens.charts`) beside each list row by its category, status chips toned by `toneFor`, the one filled button in `var(--app-primary)`, or the accent itself on the picked row; a tint alone is too pale to count",
  "table-clipped":
    "give a Metabase table's card the height of its header and every row it shows (its `limit` × about 36px a row, plus the header), or `limit` the question to the rows the card holds; leave its header cells to Metabase",
  "legend-truncated":
    "give a pie or a donut a card at least about 520px wide, beside a narrow chart rather than a table, or draw it as a `row` chart when its labels are long",
  "loud-bar":
    "lay the top bar on the page's surface with a hairline under it (`shell: \"quiet\"`), the accent only in the app's 26px mark: never a full-width saturated fill",
  "filled-buttons":
    "fill one button per region: a table's rows draw their verb framed or ghost in neutral ink, and only a bulk action above the table, or the decision pane's one primary, is filled",
  "bare-picker":
    "build the period picker of `layout-blocks.md`: two ghost chevron steps around a framed `<button>` that opens the periods; any other `<select>` takes `appearance: none` and a 14px chevron of its own",
  "picker-parts":
    "build the period picker of `layout-blocks.md`: the label is its one frame (`1px solid var(--app-border)` on `var(--app-surface)`), the steps are ghost buttons with no border or fill, and all three are 36px tall, 44px under `(pointer: coarse)`",
  "blank-mark":
    "fill the 26px mark with `var(--app-mark)`, the accent or, for an ink accent, the second hue, and draw a 14px glyph from the data inside it in `var(--app-on-mark)` as inline SVG",
  "missing-picker":
    "add the period picker to the top bar's right (_A period picker_ in `layout-blocks.md`)",
  "low-contrast":
    "a filled button's label takes `var(--app-on-primary)`; text on a tint takes the ink; muted text stays on the surface",
  "bare-money":
    'format a column of money as money: `column_settings: moneyColumns(["net_amount"], "USD")` from `src/kit/charts.ts`, beside its `"table.columns"`, puts the symbol in every cell',
  "table-outside-card":
    "put the table in a card like the other panes (`layout-blocks.md`, the table block)",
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
// Under this OKLCH lightness a button's fill reads as a dark block, whatever its hue.
const DARK_FILL_MAX = 0.5;
// Under this lightness and chroma an app's mark reads as a black square.
const MARK_BLACK_LIGHTNESS = 0.25;
const MARK_BLACK_CHROMA = 0.03;
// Pixels a period picker's parts may differ in height before they show out of line.
const PICKER_HEIGHT_TOLERANCE = 1;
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
// A body row taller than this holds more than two lines.
const TABLE_ROW_MAX = 72;
// More cells a row than this, the checkbox and the buttons aside, squeeze each one onto lines.
const TABLE_CELLS_MAX: Record<ViewName, number> = { desktop: 5, mobile: 3 };
// A label this far from grey is a color, not ink; this far, at a red or green hue, a state.
const INK_CHROMA_MAX = 0.15;
const STATE_CHROMA_MIN = 0.25;
const RED_HUE_MAX = 15;
const RED_HUE_MIN = 345;
const GREEN_HUE_MIN = 85;
const GREEN_HUE_MAX = 165;
// WCAG 2's floors: 4.5:1 for text, 3:1 for large text.
const TEXT_CONTRAST_MIN = 4.5;
const LARGE_TEXT_CONTRAST_MIN = 3;
// A cell that is all figure or date: an amount, a count with its unit, a percentage, a date, a
// time, an age.
const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?";
const FIGURE_TEXTS = [
  /^[−+-]?[$€£¥]?\s?\d[\d,.\s]*(?:%|[kKMB]|\s?[A-Za-z]{1,5})?$/,
  new RegExp(
    `^(?:[A-Z][a-z]{2,8},?\\s)?${MONTH}\\s\\d{1,2}(?:,?\\s\\d{4})?(?:,?\\s(?:at\\s)?\\d{1,2}:\\d{2}(?:\\s?[AP]M)?)?$`,
  ),
  new RegExp(`^\\d{1,2}\\s${MONTH}(?:,?\\s\\d{4})?$`),
  /^\d{4}-\d{2}-\d{2}(?:[T\s][\d:.]+Z?)?$/,
  /^\d{1,2}\/\d{1,2}\/\d{2,4}$/,
  /^\d{1,2}:\d{2}(?:\s?[AP]M)?$/,
  /^\d+\s?[a-z]+\sago$/,
];
// Cells whose tops are this close sit in one row; cards in a row this close in height read as one.
const ROW_TOLERANCE = 8;
const PAIR_HEIGHT_TOLERANCE = 8;
// A page with fewer charts than this has no charts for a table to come after.
const TABLES_LAST_MIN_CHARTS = 2;
const MONITOR_ROW_MAX = 2;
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

// A label's state hue: red or green when it is far from grey at that hue; null otherwise.
function stateHue(rgb: number[]): "green" | "red" | null {
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  if (span / 255 < STATE_CHROMA_MIN) {
    return null;
  }
  const sector =
    max === r ? ((g - b) / span + 6) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  const hue = sector * 60;
  if (hue <= RED_HUE_MAX || hue >= RED_HUE_MIN) {
    return "red";
  }
  return hue >= GREEN_HUE_MIN && hue <= GREEN_HUE_MAX ? "green" : null;
}

// Why a button reads as a state's text or as no button at all; null when it reads as a button.
function bareReason(button: Item<"buttons">): string | null {
  const rgb = button.color === null ? null : parseHex(button.color);
  if (rgb === null) {
    return null;
  }
  const hue = stateHue(rgb);
  if (hue !== null) {
    return `${hue} label`;
  }
  const ink = (Math.max(...rgb) - Math.min(...rgb)) / 255 <= INK_CHROMA_MAX;
  return !button.framed && !button.filled && !ink ? "bare colored text" : null;
}

function wrappedCells(table: Item<"tables">): string[] {
  const isFigure = (text: string) => FIGURE_TEXTS.some((pattern) => pattern.test(text.trim()));
  const headers = table.headers.filter((cell) => cell.lines > 1);
  const body = table.rows.flatMap((row) =>
    row.cells.filter((cell) => cell.stampLines > 1 || (cell.lines > 1 && isFigure(cell.text))),
  );
  return [...new Set([...headers, ...body].map((cell) => cell.text))];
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

function dataCells(cells: Item<"tables">["headers"]): number {
  return cells.filter((cell) => !cell.controlsOnly).length;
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

function rowsOf(regions: Item<"regions">[]): Item<"regions">[][] {
  const rows: Item<"regions">[][] = [];
  for (const region of regions) {
    const row = rows.find((candidate) => candidate.some((other) => sideBySide(region, other)));
    if (row === undefined) {
      rows.push([region]);
    } else {
      row.push(region);
    }
  }
  return rows;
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
  ({ tables, view, viewportWidth }) =>
    tables.flatMap((table) => {
      const name = quoted(table.label);
      const wrapped = wrappedCells(table);
      const tallest = Math.max(0, ...table.rows.map((row) => row.height));
      const widest = Math.max(
        dataCells(table.headers),
        ...table.rows.map((row) => dataCells(row.cells)),
      );
      const budget = TABLE_CELLS_MAX[view];
      return [
        ...when(
          wrapped.length > 0,
          "cell-wrap",
          `${name} wraps ${quotedList(wrapped, 4)} onto a second line.`,
        ),
        ...when(
          view === "desktop" && tallest > TABLE_ROW_MAX,
          "row-height",
          `${name} has a row ${Math.round(tallest)}px tall, past ${TABLE_ROW_MAX}px.`,
        ),
        ...when(
          widest > budget,
          "column-budget",
          `${name} shows ${widest} columns at ${viewportWidth}px, past ${budget}, the checkbox and the buttons aside.`,
        ),
      ];
    }),
  ({ buttons }) => {
    const bare = buttons.flatMap((button) => {
      const reason = bareReason(button);
      return reason === null ? [] : [`${quoted(button.label)} (${reason})`];
    });
    const distinct = [...new Set(bare)];
    return when(
      distinct.length > 0,
      "bare-action",
      `Buttons that don't read as buttons: ${distinct.slice(0, 4).join(", ")}.`,
    );
  },
  ({ metabaseTables, view, viewportWidth }, { reports }) =>
    metabaseTables.flatMap((table) => {
      const name = `Metabase's table ${quoted(table.label)}`;
      const budget = TABLE_CELLS_MAX[view];
      const bareMoney = bareMoneyColumns(table);
      return [
        ...when(
          table.columns > budget,
          "column-budget",
          `${name} shows ${table.columns} columns at ${viewportWidth}px, past ${budget}.`,
        ),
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
  ({ rowLists }) =>
    rowLists.flatMap((list) =>
      when(
        !list.framed && !list.separated && !list.filled,
        "flat-list",
        `The ${list.rows} rows from ${quoted(list.label)} sit with no frame, no hairline between them and no fill, so they don't read as clickable.`,
      ),
    ),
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
  ({ buttonFills }) => {
    const heavy = buttonFills.filter(({ fill, backdrop }) => {
      const { l, c } = toOklch(fill);
      return fill !== backdrop && (c >= HUE_CHROMA_MIN || l < DARK_FILL_MAX);
    });
    return [...new Set(heavy.map((button) => button.region))].flatMap((region) => {
      const labels = heavy.filter((button) => button.region === region).map(({ label }) => label);
      return when(
        labels.length > 1,
        "filled-buttons",
        `${quoted(region)} holds ${labels.length} filled buttons: ${quotedList([...new Set(labels)], 3)}.`,
      );
    });
  },
  ({ blankButtons }) =>
    when(
      blankButtons.length > 0,
      "blank-icon-button",
      `Buttons that draw nothing: ${quotedList([...new Set(blankButtons)], 4)}.`,
    ),
  ({ pickers }, { monitor }) => [
    ...pickers.flatMap((picker) =>
      when(
        picker.native,
        "bare-picker",
        `The picker ${quoted(picker.label)} shows the browser's own arrow.`,
      ),
    ),
    ...pickers.flatMap((picker) =>
      when(
        !picker.native && !picker.chevron,
        "bare-picker",
        `The picker ${quoted(picker.label)} draws no chevron of its own.`,
      ),
    ),
    ...pickers.flatMap((picker) =>
      when(
        monitor && picker.inBar && !picker.steps,
        "bare-picker",
        `The top bar's picker ${quoted(picker.label)} has no step buttons beside it.`,
      ),
    ),
  ],
  ({ periodPickers }) =>
    periodPickers.flatMap((picker) => {
      const stepParts = picker.parts.filter(
        (_, index) => index === 0 || index === picker.parts.length - 1,
      );
      const strayFrames = [
        ...(picker.framed ? ["the whole picker"] : []),
        ...stepParts.filter((part) => part.framed).map((part) => quoted(part.name)),
      ];
      const heights = picker.parts.map((part) => part.height);
      const sizes = picker.parts.map((part) => `${quoted(part.name)} ${px(part.height)}`);
      return [
        ...when(
          strayFrames.length > 0,
          "picker-parts",
          `The picker ${quoted(picker.label)} frames more than its label: ${strayFrames.join(", ")}.`,
        ),
        ...when(
          Math.max(...heights) - Math.min(...heights) > PICKER_HEIGHT_TOLERANCE,
          "picker-parts",
          `The picker ${quoted(picker.label)} sets its parts at different heights: ${sizes.join(", ")}.`,
        ),
      ];
    }),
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
          `The figures are for ${quoted(periodNamed)}, but the top bar holds no period picker.`,
        ),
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
  ({ looseTables }) =>
    looseTables.flatMap((table) =>
      emit("table-outside-card", `${quoted(table)} sits on the page, in no card.`),
    ),
  ({ view, regions }, { monitor }) => {
    if (view !== "desktop") {
      return [];
    }
    const uneven = rowsOf(regions).flatMap((row) => {
      const heights = row.map((region) => region.cellBottom - region.cellTop);
      const cards = row.map(
        (region) => `${quoted(region.label)} ${px(region.cellBottom - region.cellTop)}`,
      );
      return when(
        row.length > 1 && Math.max(...heights) - Math.min(...heights) > PAIR_HEIGHT_TOLERANCE,
        "pair-heights",
        `Cards side by side at different heights: ${cards.join(", ")}.`,
      );
    });
    const sections = monitor ? [...new Set(regions.flatMap((region) => region.section ?? []))] : [];
    const unpaired = sections.flatMap((section) => {
      const inSection = regions.filter((region) => region.section === section);
      if (inSection.every((region) => region.kind === "table")) {
        return [];
      }
      const widest = Math.max(...rowsOf(inSection).map((row) => row.length));
      if (inSection.length === 1) {
        return emit("pair-heights", `The section ${quoted(section)} holds one chart, not a pair.`);
      }
      return when(
        widest > MONITOR_ROW_MAX,
        "pair-heights",
        `The section ${quoted(section)} puts ${widest} charts side by side, not a pair.`,
      );
    });
    return [...uneven, ...unpaired];
  },
];

// The findings of both views. A rule the desktop and the phone both break is said once, by the
// desktop, unless it is about width. `playbook` is the one BRIEF.md names: an internal app's table
// may lead, a story fills its panels, and only a monitor pairs its sections' charts.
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
