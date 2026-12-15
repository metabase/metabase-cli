// What `npm run check:render` reads in the page: `collectFacts` runs there, through Playwright,
// with the helpers `pageScript` installs first. Every judgement is in scripts/render-rules.ts.
export type ViewName = "desktop" | "mobile";

export interface CollectArgs {
  view: ViewName;
  listMax: number;
}

export type ViewFacts = ReturnType<typeof collectFacts>;

// The helpers `collectFacts` calls in the page. They run there, installed by `pageScript`, so each
// reaches nothing outside its own body.
function isShown(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  return (
    rect.width > 1 &&
    rect.height > 1 &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  );
}

// Inside one of Metabase's own components, which the app's rules don't hold.
function inMetabase(el: Element): boolean {
  return el.closest(".mb-wrapper") !== null;
}

function inFrame(el: Element): boolean {
  return el.closest('[class*="chartFrame"]') !== null;
}

// The app's own: on screen, outside Metabase's components and the chart frames.
function isOwn(el: Element): boolean {
  return isShown(el) && !inMetabase(el) && !inFrame(el);
}

function ownAll(selector: string): Element[] {
  return [...document.querySelectorAll(selector)].filter(isOwn);
}

// A color's channels and alpha, 0 to 255 and 0 to 1, from `rgb()`, `rgba()` or the
// `color(srgb …)` of a `color-mix()`; null for a color it can't read.
function channelsOf(color: string): number[] | null {
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color);
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(color);
  const scale = rgb === null ? 255 : 1;
  const match = rgb ?? srgb;
  if (match === null) {
    return null;
  }
  const [red, green, blue] = [match[1], match[2], match[3]].map((part) => Number(part) * scale);
  return [red, green, blue, Number(match[4] ?? "1")];
}

function hexOf(channels: number[]): string {
  return `#${channels
    .slice(0, 3)
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("")}`;
}

// A color as `#rrggbb`; null when transparent or unreadable.
function toHex(color: string): string | null {
  const channels = channelsOf(color);
  return channels === null || channels[3] === 0 ? null : hexOf(channels.map(Math.round));
}

// `rgba()`'s fourth channel or `color()`'s `/ alpha`; a color without one is opaque.
function isOpaque(color: string): boolean {
  const alpha =
    /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(color) ?? /\/\s*([\d.]+)\)$/.exec(color);
  return alpha === null || Number(alpha[1]) >= 1;
}

// An element's own opaque fill as `#rrggbb`; null when it has none.
function opaqueFill(el: Element): string | null {
  const fill = getComputedStyle(el).backgroundColor;
  const hex = toHex(fill);
  return hex !== null && isOpaque(fill) ? hex : null;
}

// The nearest opaque fill behind an element; null when nothing behind it is filled, as for the
// page's own ground.
function fillBehind(el: Element): string | null {
  for (let at = el.parentElement; at !== null; at = at.parentElement) {
    const fill = opaqueFill(at);
    if (fill !== null) {
      return fill;
    }
  }
  return null;
}

// The nearest opaque fill behind an element, or the canvas's white.
function backdropOf(el: Element): string {
  return fillBehind(el) ?? "#ffffff";
}

function panelOf(el: Element): string | null {
  return el.closest("section[aria-label]")?.getAttribute("aria-label") ?? null;
}

function textOf(el: Element): string {
  const text = (el instanceof HTMLElement ? el.innerText : (el.textContent ?? ""))
    .replace(/\s+/g, " ")
    .trim();
  return text === "" ? `<${el.tagName.toLowerCase()}>` : text;
}

function labelOf(el: Element): string {
  return textOf(el).slice(0, 40);
}

// The text of the first heading inside `el`; null when it holds none.
function headingIn(el: Element): string | null {
  const heading = el.querySelector("h1, h2, h3, h4");
  return heading === null ? null : textOf(heading);
}

// Smaller than 120 by 80, an svg is an icon, not a chart.
function isBigSvg(svg: Element): boolean {
  const rect = svg.getBoundingClientRect();
  return rect.width >= 120 && rect.height >= 80;
}

// The colors a chart's shape paints: a fill over an area, a stroke along a length, on a shape that
// shows. A series of zeros stacked on a bar draws shapes of no height, which paint nothing.
function paintOf(shape: Element): string[] {
  if (!shape.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
    return [];
  }
  const style = getComputedStyle(shape);
  const { width, height } = shape.getBoundingClientRect();
  const filled = width > 0 && height > 0 && Number.parseFloat(style.fillOpacity) > 0;
  const stroked =
    (width > 0 || height > 0) &&
    Number.parseFloat(style.strokeWidth) > 0 &&
    Number.parseFloat(style.strokeOpacity) > 0;
  const fill = filled ? toHex(style.fill) : null;
  const stroke = stroked ? toHex(style.stroke) : null;
  return [fill, stroke].filter((hex) => hex !== null);
}

// A filled shape's color and its box on the page.
interface FilledBox {
  fill: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

// The box a shape fills, for the bars a chart draws: Metabase's charts draw each bar as a filled
// path. Null for a shape that paints no fill.
function filledBoxOf(shape: Element): FilledBox | null {
  if (!shape.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
    return null;
  }
  const style = getComputedStyle(shape);
  const { left, top, width, height } = shape.getBoundingClientRect();
  const fill = Number.parseFloat(style.fillOpacity) > 0 ? toHex(style.fill) : null;
  if (fill === null || width <= 0 || height <= 0) {
    return null;
  }
  return { fill, x: left, y: top, width, height };
}

function scrollsOrFixed(el: Element): boolean {
  const style = getComputedStyle(el);
  return style.position === "fixed" || style.overflowX === "auto" || style.overflowX === "scroll";
}

// Text of its own, not only its children's.
function hasOwnText(el: Element): boolean {
  return [...el.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
  );
}

// The heading of the nearest box around `el` that holds one, such as its card's title.
function cardLabel(el: Element): string {
  const panel = panelOf(el);
  if (panel !== null) {
    return panel;
  }
  for (let at = el.parentElement; at !== null && at !== document.body; at = at.parentElement) {
    const heading = headingIn(at);
    if (heading !== null) {
      return heading;
    }
  }
  return labelOf(el);
}

// How far a table's last row runs past the first box around it that clips, or how far that box
// scrolls; 0 when nothing around it clips.
function clipOf(row: Element): number {
  const bottom = row.getBoundingClientRect().bottom;
  for (let at = row.parentElement; at !== null && at !== document.body; at = at.parentElement) {
    if (getComputedStyle(at).overflowY !== "visible") {
      return Math.max(
        at.scrollHeight - at.clientHeight,
        bottom - at.getBoundingClientRect().bottom,
      );
    }
  }
  return 0;
}

// `top` laid over the opaque `under` at its alpha times `opacity`: an opaque color.
function composite(top: number[], under: number[], opacity: number): number[] {
  const alpha = top[3] * opacity;
  const mixed = [0, 1, 2].map((at) => Math.round(top[at] * alpha + under[at] * (1 - alpha)));
  return [...mixed, 1];
}

// The fill text reads against: the fills of `el` and its parents, translucent ones laid over the
// first opaque one (white past the page). Null over an image or a gradient, which it can't judge.
function groundOf(el: Element): number[] | null {
  const layers: number[][] = [];
  for (let at: Element | null = el; at !== null; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.backgroundImage !== "none") {
      return null;
    }
    const fill = channelsOf(style.backgroundColor);
    if (fill !== null && fill[3] > 0) {
      layers.push(fill);
      if (fill[3] >= 1) {
        break;
      }
    }
  }
  return layers.reduceRight((under, layer) => composite(layer, under, 1), [255, 255, 255, 1]);
}

// The element's opacity times every parent's.
function opacityOf(el: Element): number {
  let opacity = 1;
  for (let at: Element | null = el; at !== null; at = at.parentElement) {
    opacity *= Number(getComputedStyle(at).opacity);
  }
  return opacity;
}

// Whether an element sits in the band a top bar takes at the head of the page.
function inTopBand(el: Element): boolean {
  const TOP_BAND = 80;
  return el.getBoundingClientRect().top + window.scrollY < TOP_BAND;
}

// A button draws something: its text, an image, a painted svg shape, a filled child, or a
// pseudo-element's content.
function drawsSomething(button: Element): boolean {
  if (button instanceof HTMLElement && button.innerText.trim() !== "") {
    return true;
  }
  const pseudo = ["::before", "::after"].some((part) => {
    const content = getComputedStyle(button, part).content;
    return content !== "none" && content !== "normal" && content !== '""';
  });
  const shapes = [
    ...button.querySelectorAll(
      "svg path, svg rect, svg circle, svg ellipse, svg polygon, svg polyline, svg line, svg use, svg text",
    ),
  ].filter((shape) => {
    const svg = shape.closest("svg");
    return svg !== null && isShown(svg);
  });
  const painted = shapes.some((shape) => {
    const style = getComputedStyle(shape);
    const stroked = toHex(style.stroke) !== null && Number.parseFloat(style.strokeWidth) > 0;
    return toHex(style.fill) !== null || stroked;
  });
  const filledChild = [...button.querySelectorAll("*")].some(
    (child) =>
      isShown(child) &&
      (toHex(getComputedStyle(child).backgroundColor) !== null ||
        getComputedStyle(child).backgroundImage !== "none"),
  );
  const image = [...button.querySelectorAll("img")].some(isShown);
  return (
    pseudo || painted || filledChild || image || getComputedStyle(button).backgroundImage !== "none"
  );
}

// The skeletons and spinners on screen, Metabase's and the app's, each counted once.
function shownLoaders(): Element[] {
  const loaders = [
    ...document.querySelectorAll(
      '[class*="skeleton"], [aria-busy="true"], [role="progressbar"], [data-testid="loading-indicator"], [data-testid="loading-spinner"]',
    ),
  ].filter(isShown);
  return loaders.filter((el) => !loaders.some((other) => other !== el && other.contains(el)));
}

// Runs in the page, as `collectFacts` does: the loaders still on screen.
export function loaderCount(): number {
  return shownLoaders().length;
}

// The largest box around `el` that holds none of `others`, such as the card a chart sits in.
function cellOf(el: Element, others: Element[]): Element {
  let cell = el;
  for (
    let parent = cell.parentElement;
    parent !== null && parent !== document.body;
    parent = parent.parentElement
  ) {
    if (others.some((other) => other !== el && parent.contains(other))) {
      break;
    }
    cell = parent;
  }
  return cell;
}

// The heading of the outermost `section` that holds the cell and more than it.
function sectionOf(cell: Element): string | null {
  let label: string | null = null;
  for (let at = cell.parentElement; at !== null; at = at.parentElement) {
    const heading = at.matches("section") ? headingIn(at) : null;
    if (heading !== null) {
      label = heading;
    }
  }
  return label;
}

// The body rows of a Metabase table: it draws only those in view, so one that scrolls holds as many
// as its scroll height fits.
function metabaseRowCount(root: Element): number {
  const drawn = [...root.querySelectorAll("[data-testid='table-body'] [role='row']")];
  const first = drawn[0];
  const scroller = root.querySelector("[data-testid='table-scroll-container']");
  if (first === undefined || scroller === null) {
    return drawn.length;
  }
  const rowHeight = first.getBoundingClientRect().height;
  if (rowHeight <= 0 || scroller.scrollHeight <= scroller.clientHeight + 1) {
    return drawn.length;
  }
  const header = root.querySelector("[data-testid='table-header']");
  const headerHeight = header === null ? 0 : header.getBoundingClientRect().height;
  return Math.max(drawn.length, Math.round((scroller.scrollHeight - headerHeight) / rowHeight));
}

export const PAGE_HELPERS = [
  isShown,
  inMetabase,
  inFrame,
  isOwn,
  ownAll,
  channelsOf,
  hexOf,
  toHex,
  isOpaque,
  opaqueFill,
  fillBehind,
  backdropOf,
  panelOf,
  textOf,
  labelOf,
  headingIn,
  isBigSvg,
  paintOf,
  filledBoxOf,
  scrollsOrFixed,
  hasOwnText,
  cardLabel,
  clipOf,
  composite,
  groundOf,
  opacityOf,
  inTopBand,
  drawsSomething,
  shownLoaders,
  cellOf,
  sectionOf,
  metabaseRowCount,
];

// What the page runs before its own scripts: tsx names every function it compiles through a
// `__name` helper the page lacks, and an init script's own declarations stay in its scope, so the
// stub and each helper are set on the page's global.
export function pageScript(): string {
  const helpers = PAGE_HELPERS.map((helper) => `globalThis.${helper.name} = ${String(helper)};`);
  return ["globalThis.__name = (target) => target;", ...helpers].join("\n");
}

// Runs in the page, so it reaches only its own body and the helpers above. Positions are from the
// page's top; colors are `#rrggbb`.
export function collectFacts({ view, listMax }: CollectArgs) {
  const FRAME = '[class*="chartFrame"]';
  const viewportWidth = window.innerWidth;
  const frames = [...document.querySelectorAll(FRAME)];
  const looseSvgs = [...document.querySelectorAll("svg")].filter(
    (svg) => !inFrame(svg) && (svg.parentElement?.closest("svg") ?? null) === null && isBigSvg(svg),
  );
  const chartRoots = [...frames, ...looseSvgs];

  // Each chart: the panel it sits in (null outside one), its marks' fills and strokes, and every
  // text it draws.
  const charts = chartRoots.flatMap((root) => {
    const svgs = (root.matches("svg") ? [root] : [...root.querySelectorAll("svg")]).filter(
      isBigSvg,
    );
    if (svgs.length === 0) {
      return [];
    }
    const colors = new Set<string>();
    const texts: string[] = [];
    const marks: FilledBox[] = [];
    for (const svg of svgs) {
      for (const shape of svg.querySelectorAll(
        "path, rect, circle, ellipse, polygon, polyline, line",
      )) {
        for (const hex of paintOf(shape)) {
          colors.add(hex);
        }
      }
      for (const shape of svg.querySelectorAll("path, rect")) {
        const box = filledBoxOf(shape);
        if (box !== null) {
          marks.push(box);
        }
      }
      for (const text of svg.querySelectorAll("text")) {
        const content = (text.textContent ?? "").trim();
        if (content !== "") {
          texts.push(content);
        }
      }
    }
    return [{ title: panelOf(root), colors: [...colors], texts, marks }];
  });

  // A chart that sizes its points by a column. The SDK draws each point of a scatter as a square
  // path: a plain dot about 15px, a line's marker 6px, and a bubble wider than a dot.
  const POINT_MIN = 8;
  const DOT_MAX = 24;
  const bubbles = chartRoots.flatMap((root) => {
    const sides = [...root.querySelectorAll("svg path")].flatMap((path) => {
      const svg = path.closest("svg");
      if (svg === null || !isBigSvg(svg)) {
        return [];
      }
      const box = path.getBoundingClientRect();
      return Math.abs(box.width - box.height) <= 1 && box.width >= POINT_MIN ? [box.width] : [];
    });
    return sides.some((side) => side > DOT_MAX)
      ? [{ title: panelOf(root), points: sides.length }]
      : [];
  });

  // The text of elements outside a horizontal scroll area whose right edge passes the viewport's.
  const past = [...document.body.querySelectorAll("*")].filter((el) => {
    if (inFrame(el) || (el.parentElement?.closest("svg") ?? null) !== null) {
      return false;
    }
    if (el.getBoundingClientRect().right <= viewportWidth + 1 || !isShown(el)) {
      return false;
    }
    for (let at: Element | null = el; at !== null && at !== document.body; at = at.parentElement) {
      if (scrollsOrFixed(at)) {
        return false;
      }
    }
    return true;
  });
  const overflowing = past
    .filter((el) => !past.some((other) => other !== el && el.contains(other)))
    .map(textOf);

  // Lists and tables of the app's own longer than `listMax`, and whether a pager or a "show more"
  // sits by them.
  const lists = [
    ...document.querySelectorAll("table, ul, ol, [role='list'], [role='table'], [role='grid']"),
  ].flatMap((el) => {
    if (inFrame(el) || el.closest("nav") !== null || inMetabase(el)) {
      return [];
    }
    const rows = el.matches("table")
      ? el.querySelectorAll("tbody tr").length
      : el.matches("[role='table'], [role='grid']")
        ? el.querySelectorAll("[role='row']").length
        : el.children.length;
    if (rows <= listMax) {
      return [];
    }
    const scope = el.closest("section") ?? el.parentElement ?? el;
    const pager =
      scope.querySelector("nav[aria-label$='pages'], [aria-label='Next page']") !== null;
    const more = [...scope.querySelectorAll("button, a")].some((button) =>
      /show (?:more|all)|load more|next/i.test(button.textContent ?? ""),
    );
    const label = panelOf(el) ?? el.getAttribute("aria-label") ?? `A ${el.tagName.toLowerCase()}`;
    return [{ label, rows, paged: pager || more }];
  });

  // The tables the app draws itself: their body rows, whether a row holds a control, and whether a
  // cell draws what Metabase's table can't, an svg or a canvas wider than an icon. A bar of divs,
  // whatever its role, is Metabase's `show_mini_bar`; an image is its image column; a chip is its
  // tint by a rule.
  const TABLE = "table, [role='table'], [role='grid']";
  const CELL = "td, [role='cell'], [role='gridcell']";
  const ROW_CONTROL =
    "button, a[href], input, select, textarea, [role='button'], [role='link'], [role='checkbox'], [role='switch'], [tabindex='0']";
  const ICON_MAX = 24;
  const ownTables = [...document.querySelectorAll(TABLE)].flatMap((el) => {
    const nested = (el.parentElement?.closest(TABLE) ?? null) !== null;
    if (nested || inFrame(el) || inMetabase(el) || !isShown(el)) {
      return [];
    }
    const cells = [...el.querySelectorAll(CELL)].filter(isShown);
    const rows = new Set(cells.map((cell) => cell.closest("tr, [role='row']") ?? cell)).size;
    const control = cells.some((cell) => [...cell.querySelectorAll(ROW_CONTROL)].some(isShown));
    const visual = cells.some((cell) =>
      [...cell.querySelectorAll("svg, canvas")].some(
        (drawn) =>
          (drawn.parentElement?.closest("svg") ?? null) === null &&
          isShown(drawn) &&
          drawn.getBoundingClientRect().width > ICON_MAX,
      ),
    );
    const label = panelOf(el) ?? el.getAttribute("aria-label") ?? "A table";
    return [{ label, rows, control, visual }];
  });

  // Metabase's tables: their body rows, and each column's title over the text of its first few
  // cells.
  const SAMPLE_CELLS = 5;
  const metabaseRoots = [...document.querySelectorAll("[data-testid='table-root']")].filter(
    isShown,
  );
  const metabaseTables = metabaseRoots.map((root) => {
    const section = root.closest("section");
    const bodyCells = [...root.querySelectorAll("[role='gridcell'][data-column-id]")];
    const columnTexts = [...root.querySelectorAll("[role='columnheader'][data-header-id]")]
      .filter(isShown)
      .map((header) => {
        const id = header.getAttribute("data-header-id");
        const cells = bodyCells.filter((cell) => cell.getAttribute("data-column-id") === id);
        return { title: textOf(header), cells: cells.slice(0, SAMPLE_CELLS).map(textOf) };
      });
    return {
      label: (section === null ? null : headingIn(section)) ?? panelOf(root) ?? "A table",
      rows: metabaseRowCount(root),
      columnTexts,
    };
  });

  // Each chart and table, placed by its own box and by its cell: the largest box around it that
  // holds no other chart or table, such as its card. `section` is the heading of the outermost
  // `section` around the cell.
  const SDK_TABLE = "table, [role='grid'], [role='table'], [data-testid='table-root']";
  const sdkRoots = [...document.querySelectorAll(".mb-wrapper")].filter(
    (root) =>
      !inFrame(root) &&
      (root.parentElement?.closest(".mb-wrapper") ?? null) === null &&
      root.querySelector(`${FRAME}, h1`) === null,
  );
  const regionEls = [...frames, ...sdkRoots, ...document.querySelectorAll("table")].filter(
    (el, index, all) =>
      isShown(el) &&
      all.indexOf(el) === index &&
      !(el.matches("table") && (inMetabase(el) || inFrame(el))) &&
      (el.matches("table") || isBigSvg(el)),
  );
  const regions = regionEls.map((el) => {
    const box = el.getBoundingClientRect();
    const cell = cellOf(el, regionEls);
    const cellBox = cell.getBoundingClientRect();
    const isTable = el.matches(SDK_TABLE) || el.querySelector(SDK_TABLE) !== null;
    return {
      kind: isTable ? ("table" as const) : ("chart" as const),
      label: headingIn(cell) ?? panelOf(el) ?? `A ${el.tagName.toLowerCase()}`,
      top: box.top + window.scrollY,
      bottom: box.bottom + window.scrollY,
      cellTop: cellBox.top + window.scrollY,
      cellLeft: cellBox.left,
      cellRight: cellBox.right,
      section: sectionOf(cell),
    };
  });

  // How far each table's rows, Metabase's or the app's, run past what its card shows.
  const clipped = (holder: Element, rows: Element[]) => {
    const last = rows[rows.length - 1];
    return last === undefined ? [] : [{ label: cardLabel(holder), hidden: clipOf(last) }];
  };
  const clips = [
    ...metabaseRoots.flatMap((root) =>
      clipped(root, [...root.querySelectorAll("[data-testid='table-body'] [role='row']")]),
    ),
    ...[...document.querySelectorAll("table")]
      .filter((table) => isShown(table) && !inMetabase(table))
      .flatMap((table) => clipped(table, [...table.querySelectorAll("tbody tr")].filter(isShown))),
  ];

  // A chart legend's labels that end in an ellipsis.
  const legends = [...document.querySelectorAll("[data-testid='chart-legend']")]
    .filter(isShown)
    .map((legend) => ({
      chart: cardLabel(legend),
      truncated: [...legend.querySelectorAll("*")]
        .filter(
          (el) =>
            getComputedStyle(el).textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1,
        )
        .map(textOf),
    }));

  // The names of the app's own buttons that show no text, no drawn icon and no image.
  const blankButtons = ownAll("button")
    .filter((button) => !drawsSomething(button))
    .map((button) => button.getAttribute("aria-label") ?? "an unnamed button");

  // The app's mark: a small filled square in the top bar's left, the text beside it, its fill, and
  // whether it draws a glyph.
  const MARK_SIZE = { min: 20, max: 40 };
  const marks = [...document.querySelectorAll("#root *")].flatMap((el) => {
    const box = el.getBoundingClientRect();
    const square = Math.abs(box.width - box.height) <= 2;
    const sized = box.width >= MARK_SIZE.min && box.width <= MARK_SIZE.max;
    const left = box.left < window.innerWidth / 2;
    const control = el.closest("button, select, input, label") !== null;
    if (!square || !sized || !left || control || !inTopBand(el) || inMetabase(el) || !isShown(el)) {
      return [];
    }
    const color = opaqueFill(el);
    if (color === null || color === backdropOf(el)) {
      return [];
    }
    const holder = el.parentElement;
    return [
      { label: holder === null ? textOf(el) : labelOf(holder), color, draws: drawsSomething(el) },
    ];
  });

  // The head of the page: the header and the KPI row name the period, and the top bar or the
  // header's first line holds its picker.
  const NAMED_BAND = 480;
  const CONTROL_BAND = 160;
  const MONTH_YEAR = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}\b/;
  const PERIOD_WORD = /day|month|period|week|quarter|year|range/i;
  const named: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const holder = node.parentElement;
    const match = MONTH_YEAR.exec(node.textContent ?? "");
    if (holder === null || match === null || inMetabase(holder) || holder.closest("svg") !== null) {
      continue;
    }
    if (holder.getBoundingClientRect().top + window.scrollY < NAMED_BAND && isShown(holder)) {
      named.push(match[0]);
    }
  }
  // A period part says the window it shows (`windowAttributes` in src/kit/periods.ts): the last day
  // it covers and the data's last date.
  const windows = [...document.querySelectorAll("[data-window-end][data-last-date]")].flatMap(
    (el) => {
      const end = el.getAttribute("data-window-end");
      const lastDate = el.getAttribute("data-last-date");
      if (end === null || lastDate === null || !isShown(el)) {
        return [];
      }
      const label = el.getAttribute("aria-label") ?? cardLabel(el);
      return [{ label, end, lastDate }];
    },
  );
  const periodControl = [
    ...document.querySelectorAll(
      "select, [role='listbox'], [role='combobox'], button, [data-window-end]",
    ),
  ].some((control) => {
    const top = control.getBoundingClientRect().top + window.scrollY;
    if (top >= CONTROL_BAND || inMetabase(control) || !isShown(control)) {
      return false;
    }
    const label = [control.getAttribute("aria-label"), textOf(control)]
      .filter((part) => part !== null)
      .join(" ");
    return !control.matches("button") || PERIOD_WORD.test(label);
  });

  // The app's own text on the fill it reads against, both composited, and whether its size makes
  // it large text.
  const LARGE_PX = 24;
  const LARGE_BOLD_PX = 18.66;
  const BOLD = 600;
  const SKIPPED = "svg, option, textarea, input, [disabled], [aria-disabled='true']";
  const textPairs = [...document.querySelectorAll("#root *")].flatMap((el) => {
    if (!hasOwnText(el) || el.closest(SKIPPED) !== null || !isOwn(el)) {
      return [];
    }
    const style = getComputedStyle(el);
    const ink = channelsOf(style.color);
    const under = groundOf(el);
    if (ink === null || under === null) {
      return [];
    }
    const size = Number.parseFloat(style.fontSize);
    const large = size >= LARGE_PX || (size >= LARGE_BOLD_PX && Number(style.fontWeight) >= BOLD);
    return [
      {
        label: labelOf(el),
        color: hexOf(composite(ink, under, opacityOf(el))),
        background: hexOf(under),
        large,
      },
    ];
  });

  return {
    view,
    viewportWidth,
    pageWidth: document.documentElement.scrollWidth,
    overflowing,
    charts,
    bodyText: document.body.innerText,
    // Skeletons and loaders still on screen once the page stopped changing.
    loading: shownLoaders().length,
    lists,
    ownTables,
    metabaseTables,
    regions,
    clips,
    legends,
    blankButtons,
    marks,
    bubbles,
    // The first month the header or the KPI row names ("Apr 2026"), or null when they name none.
    periodNamed: named.length === 0 ? null : named[0],
    periodControl,
    windows,
    textPairs,
  };
}
