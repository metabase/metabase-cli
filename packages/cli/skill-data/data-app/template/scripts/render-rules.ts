// The rules `npm run check:render` holds the rendered page to. The page itself only collects facts
// (scripts/check-render.ts); every judgement is here, as plain functions over those facts.

export type ViewName = "desktop" | "mobile";

export type RenderRule =
  | "overflow"
  | "chart-color"
  | "axis-title"
  | "chart-error"
  | "stuck"
  | "pager";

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
  pager: "page the list at 10 to 25 rows with its count, or `limit` the question",
};

// More rows than this in a list the app draws itself, with no pager, runs on past a screen.
export const LIST_PAGE_MAX = 25;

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

function quoted(text: string): string {
  const short = text.length > 60 ? `${text.slice(0, 57)}…` : text;
  return `"${short}"`;
}

function chartName(chart: ChartFacts): string {
  return chart.title === null ? "A chart outside a panel" : quoted(chart.title);
}

function checkView(facts: ViewFacts, palette: Rgb[]): RenderFinding[] {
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
  return findings;
}

// The findings of both views. A rule the desktop and the phone both break is said once, by the
// desktop, unless it is about width.
export function checkRender(views: ViewFacts[], tokens: unknown): RenderFinding[] {
  const palette = tokenPalette(tokens).flatMap((color) => {
    const rgb = parseHex(color);
    return rgb === null ? [] : [rgb];
  });
  const findings = views.flatMap((facts) => checkView(facts, palette));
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
