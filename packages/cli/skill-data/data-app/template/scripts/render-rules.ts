import { contrast, toOklch } from "../src/tokens";
import { INTERNAL_PLAYBOOKS } from "./brief";
import type { PlaybookName } from "./brief";

// The rules `npm run check:render` holds the rendered page to. The page itself only collects facts
// (scripts/check-render.ts); every judgement is here, as plain functions over those facts.

export type ViewName = "desktop" | "mobile";

export type RenderRule =
  | "overflow"
  | "chart-color"
  | "axis-title"
  | "chart-error"
  | "stuck"
  | "pager"
  | "cell-wrap"
  | "row-height"
  | "column-budget"
  | "bare-action"
  | "tables-last"
  | "pair-heights"
  | "dark-panel"
  | "flat-list"
  | "no-colour"
  | "table-clipped"
  | "legend-truncated"
  | "loud-bar"
  | "filled-buttons"
  | "blank-icon-button"
  | "bare-picker"
  | "blank-mark"
  | "crowded-bubbles"
  | "missing-picker"
  | "low-contrast"
  | "table-outside-card";

export interface ChartFacts {
  // The panel the chart sits in, to name it in a finding; null for a chart outside a panel.
  title: string | null;
  // The fill and stroke colors of the chart's marks, as `#rrggbb`.
  colors: string[];
  // Every text the chart draws: axis titles, ticks, labels.
  texts: string[];
}

export interface ListFacts {
  label: string;
  rows: number;
  paged: boolean;
}

export interface CellFacts {
  text: string;
  // The lines its shown text runs over.
  lines: number;
  // The lines the longest `<time>` or `<data>` in it runs over; 0 when it holds none.
  stampLines: number;
  // Holds a checkbox or buttons and links, and no text of its own.
  controlsOnly: boolean;
}

export interface RowFacts {
  height: number;
  cells: CellFacts[];
}

// A `<table>` the app draws itself; Metabase's own tables are left out.
export interface TableFacts {
  label: string;
  headers: CellFacts[];
  rows: RowFacts[];
}

// A table Metabase draws for a question with `visualization: "table"`.
export interface MetabaseTableFacts {
  label: string;
  // Its header cells on screen.
  columns: number;
  // Its body rows: those drawn, or as many as its scroll height holds when it scrolls.
  rows: number;
}

export interface ButtonFacts {
  label: string;
  // The label's color as `#rrggbb`; null when it is transparent or unreadable.
  color: string | null;
  // A border or a ring draws its edge.
  framed: boolean;
  // A background color or image fills it.
  filled: boolean;
}

// A chart or a table on the page, placed by its own box and by its cell: the largest box around it
// that holds no other chart or table, such as its card. Positions are from the page's top.
export interface RegionFacts {
  kind: "chart" | "table";
  label: string;
  top: number;
  bottom: number;
  cellTop: number;
  cellBottom: number;
  cellLeft: number;
  cellRight: number;
  // The heading of the outermost `section` around the cell, which holds the cell and more; null
  // when none does.
  section: string | null;
}

// A box of at least 240 by 160 the app fills with an opaque color, outside Metabase's own
// components, the top bar, the nav and the buttons.
export interface PanelFacts {
  label: string;
  // Its fill and the nearest fill behind it, as `#rrggbb`.
  color: string;
  backdrop: string;
}

// Three or more clickable rows of 40px or more stacked under one parent, outside Metabase's own
// components, the top bar and the nav.
export interface RowListFacts {
  label: string;
  rows: number;
  // A border or a shadow around the rows.
  framed: boolean;
  // A border between the rows.
  separated: boolean;
  // Most rows carry a fill of their own.
  filled: boolean;
}

// A table, Metabase's or the app's, and how far its rows run past what its card shows: the last
// drawn row's bottom below the card's, or the distance its own scroll area scrolls.
export interface ClipFacts {
  label: string;
  hidden: number;
}

// A chart legend's labels that end in an ellipsis.
export interface LegendFacts {
  chart: string;
  truncated: string[];
}

// A `<header>` or banner outside Metabase's components, with an opaque fill.
// A `<select>` of the app's own: the option it shows, whether anything draws its chevron, whether it
// sits in the top bar, and whether step buttons sit beside it.
export interface PickerFacts {
  label: string;
  chevron: boolean;
  inBar: boolean;
  steps: boolean;
}

// A small filled square in the top bar's left, the app's mark: the text beside it, its fill, and
// whether it draws a glyph.
// Text of the app's own on the fill it reads against, both composited to `#rrggbb`, and whether
// its size makes it large text.
export interface TextPairFacts {
  label: string;
  color: string;
  background: string;
  large: boolean;
}

export interface MarkFacts {
  label: string;
  color: string;
  draws: boolean;
}

// A chart that sizes its points by a column, a bubble scatter: how many points it plots.
export interface BubbleFacts {
  title: string | null;
  points: number;
}

export interface BarFacts {
  label: string;
  width: number;
  color: string;
}

// A button with an opaque fill of its own, in the region it acts in: its table, its card, or the
// page.
export interface ButtonFillFacts {
  label: string;
  region: string;
  fill: string;
  backdrop: string;
}

export interface ViewFacts {
  view: ViewName;
  viewportWidth: number;
  pageWidth: number;
  // The text of elements outside a horizontal scroll area whose right edge passes the viewport's.
  overflowing: string[];
  charts: ChartFacts[];
  bodyText: string;
  // Skeletons and loaders still on screen once the page stopped changing.
  loading: number;
  lists: ListFacts[];
  tables: TableFacts[];
  metabaseTables: MetabaseTableFacts[];
  // The `<button>`s on screen outside Metabase's own components.
  buttons: ButtonFacts[];
  regions: RegionFacts[];
  panels: PanelFacts[];
  rowLists: RowListFacts[];
  // Every distinct `#rrggbb` the app's own UI paints in an opaque background, a border or its own
  // text, outside Metabase's components, the charts and the svg icons.
  uiColors: string[];
  clips: ClipFacts[];
  legends: LegendFacts[];
  bars: BarFacts[];
  buttonFills: ButtonFillFacts[];
  // The names of buttons that show no text, no drawn icon and no image.
  blankButtons: string[];
  pickers: PickerFacts[];
  marks: MarkFacts[];
  bubbles: BubbleFacts[];
  // The first month the header or the KPI row names ("Apr 2026"), or null when they name none.
  periodNamed: string | null;
  // Whether the head of the page holds a control that picks the period.
  periodControl: boolean;
  textPairs: TextPairFacts[];
  // The tables, the app's or Metabase's, that no card holds.
  looseTables: string[];
}

export interface RenderFinding {
  view: ViewName;
  rule: RenderRule;
  message: string;
}

const FIX: Record<RenderRule, string> = {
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
    "show at most 4 data columns at 1440px and 2 at 390px: fold codes, places and dates into the identity cell's detail line, leave the rest to the record, and hide what a phone can't fit; in a Metabase table, pick them with `\"table.columns\": tableColumns(shown, hidden)` from `src/charts.ts`, and on a phone (`useNarrow`) move the rest to `hidden`",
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
    "build the period picker of `layout-blocks.md`: a back and a next chevron icon button around the label, 32px tall in one hairline frame; a native `<select>` takes `appearance: none`, the frame's font and a chevron of its own",
  "blank-mark":
    "fill the 26px mark with `var(--app-mark)`, the accent or, for an ink accent, the second hue, and draw a 14px glyph from the data inside it in `var(--app-on-mark)` as inline SVG",
  "missing-picker":
    "add the period picker to the top bar's right (_A period picker_ in `layout-blocks.md`)",
  "low-contrast":
    "a filled button's label takes `var(--app-on-primary)`; text on a tint takes the ink; muted text stays on the surface",
  "table-outside-card":
    "put the table in a card like the other panes (`layout-blocks.md`, the table block)",
  "crowded-bubbles":
    "drop the dot size, or keep the size only for 15 points or fewer, such as the top 10",
  "blank-icon-button":
    'draw the icon as an inline SVG in `currentColor`, such as a 16px chevron: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>` (next: `M6 3.5 10.5 8 6 12.5`), and name the button with `aria-label`',
};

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
export const TABLE_ROW_MAX = 72;
// More cells a row than this, the checkbox and the buttons aside, squeeze each one onto lines.
const TABLE_CELLS_MAX: Record<ViewName, number> = { desktop: 5, mobile: 3 };
// A label this far from grey is a color, not ink.
const INK_CHROMA_MAX = 0.15;
// A label this far from grey, at a red or green hue, reads as a state.
const STATE_CHROMA_MIN = 0.25;
const RED_HUE_MAX = 15;
const RED_HUE_MIN = 345;
const GREEN_HUE_MIN = 85;
const GREEN_HUE_MAX = 165;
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

// Cells whose tops are this close sit in one row.
const ROW_TOLERANCE = 8;
// Cards in a row this close in height read as one height.
const PAIR_HEIGHT_TOLERANCE = 8;
// A page with fewer charts than this has no charts for a table to come after.
const TABLES_LAST_MIN_CHARTS = 2;
const MONITOR_ROW_MAX = 2;

// A color this saturated is a series color; greys, axes and gridlines sit below it.
const SERIES_SATURATION_MIN = 0.25;
// Lighter than this is a tint or a hover fill; darker is ink.
const SERIES_LIGHTNESS_MIN = 0.15;
const SERIES_LIGHTNESS_MAX = 0.9;
// Colors closer than this per channel are the same token, rounded on its way through the SDK.
const SAME_COLOR_DISTANCE = 12;
// Metabase draws a series' hover, trend line and area fill as a tint or shade of its color: a mix
// toward white or black by up to this much is still the token.
const MIX_MAX = 0.9;
const MIX_STEP = 0.05;
const WHITE: Rgb = { r: 255, g: 255, b: 255 };
const BLACK: Rgb = { r: 0, g: 0, b: 0 };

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

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function parseHex(color: string): Rgb | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color.trim());
  if (match === null) {
    return null;
  }
  return {
    r: Number.parseInt(match[1] ?? "0", 16),
    g: Number.parseInt(match[2] ?? "0", 16),
    b: Number.parseInt(match[3] ?? "0", 16),
  };
}

function isSeriesColor({ r, g, b }: Rgb): boolean {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const lightness = (max + min) / 2;
  if (lightness < SERIES_LIGHTNESS_MIN || lightness > SERIES_LIGHTNESS_MAX || max === min) {
    return false;
  }
  const saturation = (max - min) / (1 - Math.abs(2 * lightness - 1));
  return saturation >= SERIES_SATURATION_MIN;
}

function isNear(a: Rgb, b: Rgb): boolean {
  return (
    Math.abs(a.r - b.r) <= SAME_COLOR_DISTANCE &&
    Math.abs(a.g - b.g) <= SAME_COLOR_DISTANCE &&
    Math.abs(a.b - b.b) <= SAME_COLOR_DISTANCE
  );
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

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return {
    r: from.r + (to.r - from.r) * amount,
    g: from.g + (to.g - from.g) * amount,
    b: from.b + (to.b - from.b) * amount,
  };
}

function isTintOrShade(color: Rgb, token: Rgb): boolean {
  for (let amount = 0; amount <= MIX_MAX; amount += MIX_STEP) {
    if (isNear(color, mix(token, WHITE, amount)) || isNear(color, mix(token, BLACK, amount))) {
      return true;
    }
  }
  return false;
}

function foreignColors(chart: ChartFacts, palette: Rgb[]): string[] {
  const foreign = new Set<string>();
  for (const color of chart.colors) {
    const rgb = parseHex(color);
    if (rgb !== null && isSeriesColor(rgb) && !palette.some((token) => isTintOrShade(rgb, token))) {
      foreign.add(color.toLowerCase());
    }
  }
  return [...foreign];
}

interface Chroma {
  // How far the color is from grey, from 0 to 1.
  chroma: number;
  // Where it sits on the color wheel, in degrees.
  hue: number;
}

function hueSector({ r, g, b }: Rgb, max: number, span: number): number {
  if (max === r) {
    return ((g - b) / span + 6) % 6;
  }
  if (max === g) {
    return (b - r) / span + 2;
  }
  return (r - g) / span + 4;
}

function chromaOf(color: Rgb): Chroma {
  const max = Math.max(color.r, color.g, color.b);
  const span = max - Math.min(color.r, color.g, color.b);
  if (span === 0) {
    return { chroma: 0, hue: 0 };
  }
  return { chroma: span / 255, hue: hueSector(color, max, span) * 60 };
}

function stateHue(color: Rgb): "green" | "red" | null {
  const { chroma, hue } = chromaOf(color);
  if (chroma < STATE_CHROMA_MIN) {
    return null;
  }
  if (hue <= RED_HUE_MAX || hue >= RED_HUE_MIN) {
    return "red";
  }
  return hue >= GREEN_HUE_MIN && hue <= GREEN_HUE_MAX ? "green" : null;
}

function isFigure(text: string): boolean {
  const trimmed = text.trim();
  return FIGURE_TEXTS.some((pattern) => pattern.test(trimmed));
}

function wrappedCells(table: TableFacts): string[] {
  const headers = table.headers.filter((cell) => cell.lines > 1);
  const body = table.rows.flatMap((row) =>
    row.cells.filter((cell) => cell.stampLines > 1 || (cell.lines > 1 && isFigure(cell.text))),
  );
  return [...new Set([...headers, ...body].map((cell) => cell.text))];
}

function dataCells(cells: CellFacts[]): number {
  return cells.filter((cell) => !cell.controlsOnly).length;
}

// Why a button reads as a state's text or as no button at all; null when it reads as a button.
function bareReason(button: ButtonFacts): string | null {
  const rgb = button.color === null ? null : parseHex(button.color);
  if (rgb === null) {
    return null;
  }
  const hue = stateHue(rgb);
  if (hue !== null) {
    return `${hue} label`;
  }
  const ink = chromaOf(rgb).chroma <= INK_CHROMA_MAX;
  return !button.framed && !button.filled && !ink ? "bare colored text" : null;
}

function checkPanels(panels: PanelFacts[], add: (rule: RenderRule, message: string) => void): void {
  for (const panel of panels) {
    const ground = toOklch(panel.backdrop).l;
    if (ground >= LIGHT_GROUND_MIN && ground - toOklch(panel.color).l > PANEL_DARKER_MAX) {
      add(
        "dark-panel",
        `${quoted(panel.label)} sits on ${panel.color}, darker than the ${panel.backdrop} behind it.`,
      );
    }
  }
}

function checkRowLists(
  lists: RowListFacts[],
  add: (rule: RenderRule, message: string) => void,
): void {
  for (const list of lists) {
    if (!list.framed && !list.separated && !list.filled) {
      add(
        "flat-list",
        `The ${list.rows} rows from ${quoted(list.label)} sit with no frame, no hairline between them and no fill, so they don't read as clickable.`,
      );
    }
  }
}

function isHeavyFill({ fill, backdrop }: ButtonFillFacts): boolean {
  const { l, c } = toOklch(fill);
  return fill !== backdrop && (c >= HUE_CHROMA_MIN || l < DARK_FILL_MAX);
}

function checkSurfaces(
  facts: ViewFacts,
  story: boolean,
  add: (rule: RenderRule, message: string) => void,
): void {
  for (const clip of facts.clips.filter((entry) => entry.hidden > CLIP_MAX)) {
    add(
      "table-clipped",
      `${quoted(clip.label)} runs ${Math.round(clip.hidden)}px past its card, so its last row shows cut.`,
    );
  }
  for (const legend of facts.legends.filter((entry) => entry.truncated.length > 0)) {
    add(
      "legend-truncated",
      `${quoted(legend.chart)} cuts its legend short: ${legend.truncated.slice(0, 3).map(quoted).join(", ")}.`,
    );
  }
  const loud = facts.bars.filter(
    (bar) => bar.width >= BAR_MIN_WIDTH && toOklch(bar.color).c >= BAR_CHROMA_MAX,
  );
  for (const bar of story ? [] : loud) {
    add("loud-bar", `The bar ${quoted(bar.label)} fills ${bar.width}px with ${bar.color}.`);
  }
  const heavy = facts.buttonFills.filter(isHeavyFill);
  for (const region of new Set(heavy.map((button) => button.region))) {
    const labels = heavy.filter((button) => button.region === region).map((button) => button.label);
    if (labels.length > 1) {
      add(
        "filled-buttons",
        `${quoted(region)} holds ${labels.length} filled buttons: ${[...new Set(labels)].slice(0, 3).map(quoted).join(", ")}.`,
      );
    }
  }
  if (facts.blankButtons.length > 0) {
    add(
      "blank-icon-button",
      `Buttons that draw nothing: ${[...new Set(facts.blankButtons)].slice(0, 4).map(quoted).join(", ")}.`,
    );
  }
}

// WCAG 2's floors: 4.5:1 for text, 3:1 for large text.
const TEXT_CONTRAST_MIN = 4.5;
const LARGE_TEXT_CONTRAST_MIN = 3;
// APCA's floor for any text, Lc 45. WCAG 2's ratio passes dark text on a mid-tone fill, black on a
// mid purple at 4.6:1, that reads as mud; APCA's lightness contrast, at Lc 33 there, does not.
const APCA_LC_MIN = 45;
// SAPC-APCA 0.0.98G's constants: the screen luminance, the soft clamp near black, the exponents
// for each polarity, the scale and the offset.
const APCA = {
  gamma: 2.4,
  coefficients: [0.2126729, 0.7151522, 0.072175],
  blackThreshold: 0.022,
  blackClamp: Math.SQRT2,
  deltaMin: 0.0005,
  normalBackground: 0.56,
  normalText: 0.57,
  reverseBackground: 0.65,
  reverseText: 0.62,
  scale: 1.14,
  offset: 0.027,
  clip: 0.1,
} as const;

function apcaLuminance(color: string): number | null {
  const rgb = parseHex(color);
  if (rgb === null) {
    return null;
  }
  const [red, green, blue] = APCA.coefficients;
  const y =
    red * (rgb.r / 255) ** APCA.gamma +
    green * (rgb.g / 255) ** APCA.gamma +
    blue * (rgb.b / 255) ** APCA.gamma;
  return y < APCA.blackThreshold ? y + (APCA.blackThreshold - y) ** APCA.blackClamp : y;
}

// APCA's lightness contrast of text on a background, as an unsigned Lc from 0 to about 106.
function apcaContrast(text: string, background: string): number | null {
  const textY = apcaLuminance(text);
  const backgroundY = apcaLuminance(background);
  if (textY === null || backgroundY === null) {
    return null;
  }
  if (Math.abs(backgroundY - textY) < APCA.deltaMin) {
    return 0;
  }
  const darkText = backgroundY > textY;
  const raw = darkText
    ? (backgroundY ** APCA.normalBackground - textY ** APCA.normalText) * APCA.scale
    : (textY ** APCA.reverseText - backgroundY ** APCA.reverseBackground) * APCA.scale;
  return raw < APCA.clip ? 0 : (raw - APCA.offset) * 100;
}

// Why a text's color pair fails, or null when it reads.
function contrastShortfall(pair: TextPairFacts): string | null {
  const ratio = contrast(pair.color, pair.background);
  const floor = pair.large ? LARGE_TEXT_CONTRAST_MIN : TEXT_CONTRAST_MIN;
  const shown = Math.floor(ratio * 10) / 10;
  if (ratio < floor) {
    return `${shown}:1, under ${floor}:1`;
  }
  const lightness = apcaContrast(pair.color, pair.background);
  if (lightness !== null && lightness < APCA_LC_MIN) {
    const passing = Math.round(ratio * 10) / 10;
    return `${passing}:1, but its lightness contrast is Lc ${Math.round(lightness)}, under Lc ${APCA_LC_MIN}`;
  }
  return null;
}

function checkContrast(facts: ViewFacts, add: (rule: RenderRule, message: string) => void): void {
  const groups = new Map<string, TextPairFacts[]>();
  for (const pair of facts.textPairs) {
    if (contrastShortfall(pair) !== null) {
      const floor = pair.large ? LARGE_TEXT_CONTRAST_MIN : TEXT_CONTRAST_MIN;
      const key = `${pair.color} ${pair.background} ${floor}`;
      const group = groups.get(key);
      if (group === undefined) {
        groups.set(key, [pair]);
      } else {
        group.push(pair);
      }
    }
  }
  for (const pairs of groups.values()) {
    const [first] = pairs;
    const shortfall = first === undefined ? null : contrastShortfall(first);
    if (first === undefined || shortfall === null) {
      continue;
    }
    const count = pairs.length > 1 ? ` (×${pairs.length})` : "";
    add(
      "low-contrast",
      `${quoted(first.label)}${count} is ${first.color} on ${first.background}: ${shortfall}.`,
    );
  }
  for (const table of facts.looseTables) {
    add("table-outside-card", `${quoted(table)} sits on the page, in no card.`);
  }
}

function checkChrome(
  facts: ViewFacts,
  monitor: boolean,
  add: (rule: RenderRule, message: string) => void,
): void {
  for (const picker of facts.pickers.filter((entry) => !entry.chevron)) {
    add("bare-picker", `The picker ${quoted(picker.label)} draws no chevron of its own.`);
  }
  const lone = facts.pickers.filter((entry) => entry.inBar && !entry.steps);
  for (const picker of monitor ? lone : []) {
    add(
      "bare-picker",
      `The top bar's picker ${quoted(picker.label)} has no step buttons beside it.`,
    );
  }
  for (const chart of facts.bubbles.filter((entry) => entry.points > BUBBLE_POINTS_MAX)) {
    add(
      "crowded-bubbles",
      `${chartName(chart)} sizes ${chart.points} points by a column, so the bubbles cover each other.`,
    );
  }
  if (monitor && facts.periodNamed !== null && !facts.periodControl) {
    add(
      "missing-picker",
      `The figures are for ${quoted(facts.periodNamed)}, but the top bar holds no period picker.`,
    );
  }
  for (const mark of facts.marks) {
    const { l, c } = toOklch(mark.color);
    const black = l < MARK_BLACK_LIGHTNESS && c < MARK_BLACK_CHROMA;
    if (!mark.draws || black) {
      const what = [mark.draws ? null : "empty", black ? "near-black" : null]
        .filter((word) => word !== null)
        .join(" and ");
      add("blank-mark", `The mark beside ${quoted(mark.label)} is ${what}: ${mark.color}.`);
    }
  }
}

function checkColour(facts: ViewFacts, add: (rule: RenderRule, message: string) => void): void {
  if (!facts.uiColors.some((color) => toOklch(color).c >= HUE_CHROMA_MIN)) {
    add(
      "no-colour",
      `The app's own UI shows no color: its ${facts.uiColors.length} backgrounds, borders and texts outside Metabase's components and the charts are all ink or grey.`,
    );
  }
}

function checkMetabaseTables(
  facts: ViewFacts,
  reports: boolean,
  add: (rule: RenderRule, message: string) => void,
): void {
  const budget = TABLE_CELLS_MAX[facts.view];
  for (const table of facts.metabaseTables) {
    const name = `Metabase's table ${quoted(table.label)}`;
    if (table.columns > budget) {
      add(
        "column-budget",
        `${name} shows ${table.columns} columns at ${facts.viewportWidth}px, past ${budget}.`,
      );
    }
    if (reports && table.rows > METABASE_TABLE_ROWS_MAX) {
      add("pager", `${name} shows ${table.rows} rows, past ${METABASE_TABLE_ROWS_MAX}.`);
    }
  }
}

function checkTables(facts: ViewFacts, add: (rule: RenderRule, message: string) => void): void {
  for (const table of facts.tables) {
    const name = quoted(table.label);
    const wrapped = wrappedCells(table);
    if (wrapped.length > 0) {
      add(
        "cell-wrap",
        `${name} wraps ${wrapped.slice(0, 4).map(quoted).join(", ")} onto a second line.`,
      );
    }
    const tallest = Math.max(0, ...table.rows.map((row) => row.height));
    if (facts.view === "desktop" && tallest > TABLE_ROW_MAX) {
      add(
        "row-height",
        `${name} has a row ${Math.round(tallest)}px tall, past ${TABLE_ROW_MAX}px.`,
      );
    }
    const widest = Math.max(
      dataCells(table.headers),
      ...table.rows.map((row) => dataCells(row.cells)),
    );
    const budget = TABLE_CELLS_MAX[facts.view];
    if (widest > budget) {
      add(
        "column-budget",
        `${name} shows ${widest} columns at ${facts.viewportWidth}px, past ${budget}, the checkbox and the buttons aside.`,
      );
    }
  }
  const bare = facts.buttons.flatMap((button) => {
    const reason = bareReason(button);
    return reason === null ? [] : [`${quoted(button.label)} (${reason})`];
  });
  const distinct = [...new Set(bare)];
  if (distinct.length > 0) {
    add("bare-action", `Buttons that don't read as buttons: ${distinct.slice(0, 4).join(", ")}.`);
  }
}

function sideBySide(a: RegionFacts, b: RegionFacts): boolean {
  const apart = a.cellRight <= b.cellLeft + 1 || b.cellRight <= a.cellLeft + 1;
  return apart && Math.abs(a.cellTop - b.cellTop) <= ROW_TOLERANCE;
}

function rowsOf(regions: RegionFacts[]): RegionFacts[][] {
  const rows: RegionFacts[][] = [];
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

function checkTablesLast(
  regions: RegionFacts[],
  add: (rule: RenderRule, message: string) => void,
): void {
  const charts = regions.filter((region) => region.kind === "chart");
  if (charts.length < TABLES_LAST_MIN_CHARTS) {
    return;
  }
  const chartsEnd = Math.max(...charts.map((chart) => chart.bottom));
  for (const table of regions.filter((region) => region.kind === "table")) {
    const paired = charts.some(
      (chart) =>
        sideBySide(table, chart) || (table.section !== null && chart.section === table.section),
    );
    if (!paired && table.top < chartsEnd - 1) {
      add(
        "tables-last",
        `${quoted(table.label)} starts at ${px(table.top)}, above charts that end at ${px(chartsEnd)}.`,
      );
    }
  }
}

function checkPairHeights(
  regions: RegionFacts[],
  monitor: boolean,
  add: (rule: RenderRule, message: string) => void,
): void {
  for (const row of rowsOf(regions)) {
    const heights = row.map((region) => region.cellBottom - region.cellTop);
    if (row.length > 1 && Math.max(...heights) - Math.min(...heights) > PAIR_HEIGHT_TOLERANCE) {
      const cards = row.map(
        (region) => `${quoted(region.label)} ${px(region.cellBottom - region.cellTop)}`,
      );
      add("pair-heights", `Cards side by side at different heights: ${cards.join(", ")}.`);
    }
  }
  if (!monitor) {
    return;
  }
  const sections = [...new Set(regions.flatMap((region) => region.section ?? []))];
  for (const section of sections) {
    const inSection = regions.filter((region) => region.section === section);
    if (inSection.every((region) => region.kind === "table")) {
      continue;
    }
    const widest = Math.max(...rowsOf(inSection).map((row) => row.length));
    if (inSection.length === 1) {
      add("pair-heights", `The section ${quoted(section)} holds one chart, not a pair.`);
    } else if (widest > MONITOR_ROW_MAX) {
      add(
        "pair-heights",
        `The section ${quoted(section)} puts ${widest} charts side by side, not a pair.`,
      );
    }
  }
}

function quoted(text: string): string {
  const short = text.length > 60 ? `${text.slice(0, 57)}…` : text;
  return `"${short}"`;
}

function chartName(chart: Pick<ChartFacts, "title">): string {
  return chart.title === null ? "A chart outside a panel" : quoted(chart.title);
}

function checkView(
  facts: ViewFacts,
  palette: Rgb[],
  playbook: PlaybookName | null,
): RenderFinding[] {
  const findings: RenderFinding[] = [];
  const add = (rule: RenderRule, message: string) =>
    findings.push({ view: facts.view, rule, message });

  if (facts.pageWidth > facts.viewportWidth + 1) {
    const what =
      facts.overflowing.length > 0
        ? `, at ${facts.overflowing.slice(0, 3).map(quoted).join(", ")}`
        : "";
    add(
      "overflow",
      `The page is ${facts.pageWidth}px wide in a ${facts.viewportWidth}px viewport${what}.`,
    );
  } else if (facts.overflowing.length > 0) {
    add(
      "overflow",
      `Runs past the right edge: ${facts.overflowing.slice(0, 3).map(quoted).join(", ")}.`,
    );
  }
  for (const chart of facts.charts) {
    const foreign = foreignColors(chart, palette);
    if (foreign.length > 0) {
      add(
        "chart-color",
        `${chartName(chart)} draws ${foreign.join(", ")}, a color the look doesn't hold.`,
      );
    }
    const defaults = [
      ...new Set(chart.texts.filter((text) => DEFAULT_AXIS_TITLE.test(text.trim()))),
    ];
    if (defaults.length > 0) {
      add(
        "axis-title",
        `${chartName(chart)} shows Metabase's own ${defaults.map(quoted).join(", ")}.`,
      );
    }
  }
  const errors = ERROR_TEXTS.filter((text) => facts.bodyText.includes(text));
  if (errors.length > 0) {
    add("chart-error", `The page shows ${errors.map(quoted).join(", ")}.`);
  }
  if (facts.loading > 0) {
    add(
      "stuck",
      `${facts.loading} region${facts.loading === 1 ? " is" : "s are"} still loading once the page settled.`,
    );
  }
  for (const list of facts.lists) {
    if (list.rows > LIST_PAGE_MAX && !list.paged) {
      add("pager", `${quoted(list.label)} lists ${list.rows} rows with no pager.`);
    }
  }
  checkTables(facts, add);
  const reports = playbook === null || !INTERNAL_PLAYBOOKS.includes(playbook);
  checkMetabaseTables(facts, reports, add);
  if (reports) {
    checkTablesLast(facts.regions, add);
  }
  if (playbook === null || !FILLED_PLAYBOOKS.has(playbook)) {
    checkPanels(facts.panels, add);
  }
  checkRowLists(facts.rowLists, add);
  checkColour(facts, add);
  checkSurfaces(facts, playbook !== null && FILLED_PLAYBOOKS.has(playbook), add);
  checkChrome(facts, playbook === "monitor", add);
  checkContrast(facts, add);
  if (facts.view === "desktop") {
    checkPairHeights(facts.regions, playbook === "monitor", add);
  }
  return findings;
}

// The findings of both views. A rule the desktop and the phone both break is said once, by the
// desktop, unless it is about width. `playbook` is the one BRIEF.md names: an internal app's table
// may lead, and only a monitor pairs its sections' charts.
export function checkRender(
  views: ViewFacts[],
  tokens: unknown,
  playbook: PlaybookName | null,
): RenderFinding[] {
  const palette = tokenPalette(tokens).flatMap((color) => {
    const rgb = parseHex(color);
    return rgb === null ? [] : [rgb];
  });
  const findings = views.flatMap((facts) => checkView(facts, palette, playbook));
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
