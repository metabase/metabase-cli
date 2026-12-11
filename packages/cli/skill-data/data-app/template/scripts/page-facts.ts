// What `npm run check:render` reads in the page: `collectFacts` runs there, through Playwright,
// with the helpers `pageScript` installs first.
import type {
  BarFacts,
  BubbleFacts,
  ButtonFacts,
  ButtonFillFacts,
  CellFacts,
  ClipFacts,
  ChartFacts,
  LegendFacts,
  ListFacts,
  MarkFacts,
  MetabaseTableFacts,
  PanelFacts,
  PickerFacts,
  TextPairFacts,
  RegionFacts,
  RowFacts,
  RowListFacts,
  TableFacts,
  ViewFacts,
  ViewName,
} from "./render-rules";

export interface CollectArgs {
  view: ViewName;
  listMax: number;
}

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

// `rgb()` and `rgba()`, or `color(srgb …)` for a `color-mix()`, as `#rrggbb`; null when transparent.
function toHex(color: string): string | null {
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color);
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(color);
  const scale = rgb === null ? 255 : 1;
  const match = rgb ?? srgb;
  if (match === null || Number(match[4] ?? "1") === 0) {
    return null;
  }
  const channels = [match[1], match[2], match[3]].map((channel) =>
    Math.round(Number(channel) * scale)
      .toString(16)
      .padStart(2, "0"),
  );
  return `#${channels.join("")}`;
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

// Smaller than 120 by 80, an svg is an icon, not a chart.
function isBigSvg(svg: Element): boolean {
  const rect = svg.getBoundingClientRect();
  return rect.width >= 120 && rect.height >= 80;
}

function scrollsOrFixed(el: Element): boolean {
  const style = getComputedStyle(el);
  return style.position === "fixed" || style.overflowX === "auto" || style.overflowX === "scroll";
}

// A border with a color on any side, or a shadow.
function isFramed(el: Element): boolean {
  const style = getComputedStyle(el);
  const edge = ["top", "right", "bottom", "left"].some(
    (side) =>
      Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
      toHex(style.getPropertyValue(`border-${side}-color`)) !== null,
  );
  return edge || style.boxShadow !== "none";
}

// A border with a color above or below, as a hairline between rows draws.
function isRuled(el: Element): boolean {
  const style = getComputedStyle(el);
  return ["top", "bottom"].some(
    (side) =>
      Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
      toHex(style.getPropertyValue(`border-${side}-color`)) !== null,
  );
}

// The nearest opaque fill behind an element: an ancestor's, or the canvas's white.
function backdropOf(el: Element): string {
  const CANVAS = "#ffffff";
  for (let at = el.parentElement; at !== null; at = at.parentElement) {
    const color = getComputedStyle(at).backgroundColor;
    const hex = toHex(color);
    if (hex !== null && isOpaque(color)) {
      return hex;
    }
  }
  return CANVAS;
}

// `rgba()`'s fourth channel or `color()`'s `/ alpha`; a color without one is opaque.
function isOpaque(color: string): boolean {
  const alpha =
    /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(color) ?? /\/\s*([\d.]+)\)$/.exec(color);
  return alpha === null || Number(alpha[1]) >= 1;
}

// The box a row sits in: its parents up to the first that holds more than it, as a list item does.
function itemOf(el: Element): Element {
  let item = el;
  while (item.parentElement !== null && item.parentElement.childElementCount === 1) {
    item = item.parentElement;
  }
  return item;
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
    const heading = at.querySelector("h1, h2, h3, h4");
    if (heading !== null) {
      return textOf(heading);
    }
  }
  return textOf(el).slice(0, 40);
}

// The nearest box around `el` drawn as a card: a border, a shadow, or a fill of its own.
function cardOf(el: Element): Element | null {
  for (let at = el.parentElement; at !== null && at !== document.body; at = at.parentElement) {
    const fill = getComputedStyle(at).backgroundColor;
    const hex = toHex(fill);
    if (isFramed(at) || (hex !== null && isOpaque(fill) && hex !== backdropOf(at))) {
      return at;
    }
  }
  return null;
}

// How far a row's bottom runs past the first box around it that clips, or how far that box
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

// A button draws something: its text, an image, a painted svg shape, a filled child, or a
// pseudo-element's content.
// A color's channels and alpha, 0 to 255 and 0 to 1; null for a color it can't read.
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

// `top` laid over the opaque `under` at its alpha times `opacity`: an opaque color.
function composite(top: number[], under: number[], opacity: number): number[] {
  const alpha = top[3] * opacity;
  const mixed = [0, 1, 2].map((at) => Math.round(top[at] * alpha + under[at] * (1 - alpha)));
  return [...mixed, 1];
}

function hexOf(channels: number[]): string {
  return `#${channels
    .slice(0, 3)
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("")}`;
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

// The box around a table that reads as a card: its own opaque fill, apart from what's behind it,
// and a border, a shadow or a radius of 8px or more. Null when none up to the page holds it.
function tableCardOf(table: Element): Element | null {
  const CARD_RADIUS_MIN = 8;
  const start = table.closest(".mb-wrapper") ?? table;
  for (let at = start.parentElement; at !== null && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at);
    const fill = toHex(style.backgroundColor);
    const rounded = Number.parseFloat(style.borderTopLeftRadius) >= CARD_RADIUS_MIN;
    const own = fill !== null && isOpaque(style.backgroundColor) && fill !== backdropOf(at);
    if (own && (isFramed(at) || rounded)) {
      return at;
    }
  }
  return null;
}

// The control group a `<select>` sits in with its steps: the nearest `role="group"` or framed box
// within a few levels, else its parent.
function pickerGroupOf(select: Element): Element | null {
  const GROUP_DEPTH = 3;
  let at = select.parentElement;
  for (let depth = 0; at !== null && depth < GROUP_DEPTH; depth += 1) {
    if (at.matches("[role='group']") || isFramed(at)) {
      return at;
    }
    at = at.parentElement;
  }
  return select.parentElement;
}

// The nearest opaque fill behind an element, as `#rrggbb`; null when nothing behind it is filled,
// as for the page's own ground.
function fillBehind(el: Element): string | null {
  for (let at = el.parentElement; at !== null; at = at.parentElement) {
    const color = getComputedStyle(at).backgroundColor;
    const hex = toHex(color);
    if (hex !== null && isOpaque(color)) {
      return hex;
    }
  }
  return null;
}

// Whether something draws a `<select>`'s chevron: the browser, its own background image, or a
// painted svg or a pseudo-element beside it that is not a button's.
function chevronOf(select: Element): boolean {
  const style = getComputedStyle(select);
  if (style.appearance !== "none" || style.backgroundImage !== "none") {
    return true;
  }
  const holder = pickerGroupOf(select);
  if (holder === null) {
    return false;
  }
  const wrappers: Element[] = [];
  for (let at = select.parentElement; at !== null; at = at.parentElement) {
    wrappers.push(at);
    if (at === holder) {
      break;
    }
  }
  const pseudo = wrappers.some((wrapper) =>
    ["::before", "::after"].some((part) => {
      const content = getComputedStyle(wrapper, part).content;
      return content !== "none" && content !== "normal";
    }),
  );
  const icons = [...holder.querySelectorAll("svg")].filter(
    (svg) => svg.closest("button") === null && isShown(svg),
  );
  return pseudo || icons.some(drawsSomething);
}

// Whether an element sits in the band a top bar takes at the head of the page.
function inTopBand(el: Element): boolean {
  const TOP_BAND = 80;
  return el.getBoundingClientRect().top + window.scrollY < TOP_BAND;
}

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

// Inside one of Metabase's own components, which the app's rules don't hold.
function inMetabase(el: Element): boolean {
  return el.closest(".mb-wrapper") !== null;
}

// The lines an element's shown text runs over: text boxes that start below the line before them.
function lineCount(el: Element): number {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const boxes: DOMRect[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if ((node.textContent ?? "").trim() === "" || parent === null || !isShown(parent)) {
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    boxes.push(...[...range.getClientRects()].filter((box) => box.width > 0));
  }
  boxes.sort((a, b) => a.top - b.top);
  let lines = 0;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const box of boxes) {
    if (box.top >= bottom - 2) {
      lines += 1;
      bottom = box.bottom;
    } else {
      bottom = Math.max(bottom, box.bottom);
    }
  }
  return lines;
}

function cellFacts(cell: Element): CellFacts {
  const CONTROL = "button, a, input, select, label, [role='button'], [role='checkbox']";
  const stamps = [...cell.querySelectorAll("time, data")].map(lineCount);
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  let ownText = false;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if ((node.textContent ?? "").trim() !== "" && node.parentElement?.closest(CONTROL) === null) {
      ownText = true;
    }
  }
  return {
    text: textOf(cell),
    lines: lineCount(cell),
    stampLines: Math.max(0, ...stamps),
    controlsOnly: !ownText && cell.querySelector(CONTROL) !== null,
  };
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
    const heading = at.matches("section") ? at.querySelector("h1, h2, h3, h4") : null;
    if (heading !== null) {
      label = textOf(heading);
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

const PAGE_HELPERS = [
  isShown,
  toHex,
  panelOf,
  textOf,
  isBigSvg,
  scrollsOrFixed,
  inMetabase,
  lineCount,
  cellFacts,
  cellOf,
  sectionOf,
  metabaseRowCount,
  isFramed,
  isRuled,
  backdropOf,
  isOpaque,
  itemOf,
  hasOwnText,
  cardLabel,
  cardOf,
  clipOf,
  drawsSomething,
  channelsOf,
  composite,
  hexOf,
  groundOf,
  opacityOf,
  tableCardOf,
  shownLoaders,
  pickerGroupOf,
  fillBehind,
  chevronOf,
  inTopBand,
];

// What the page runs before its own scripts: tsx names every function it compiles through a
// `__name` helper the page lacks, and an init script's own declarations stay in its scope, so the
// stub and each helper are set on the page's global.
export function pageScript(): string {
  const helpers = PAGE_HELPERS.map((helper) => `globalThis.${helper.name} = ${String(helper)};`);
  return ["globalThis.__name = (target) => target;", ...helpers].join("\n");
}

// Runs in the page, so it reaches only its own body and the helpers above.
export function collectFacts({ view, listMax }: CollectArgs): ViewFacts {
  const FRAME = '[class*="chartFrame"]';
  const viewportWidth = window.innerWidth;
  const frames = [...document.querySelectorAll(FRAME)];
  const looseSvgs = [...document.querySelectorAll("svg")].filter(
    (svg) =>
      svg.closest(FRAME) === null &&
      (svg.parentElement?.closest("svg") ?? null) === null &&
      isBigSvg(svg),
  );
  const charts: ChartFacts[] = [...frames, ...looseSvgs].flatMap((root) => {
    const svgs = (root.matches("svg") ? [root] : [...root.querySelectorAll("svg")]).filter(
      isBigSvg,
    );
    if (svgs.length === 0) {
      return [];
    }
    const colors = new Set<string>();
    const texts: string[] = [];
    for (const svg of svgs) {
      for (const shape of svg.querySelectorAll(
        "path, rect, circle, ellipse, polygon, polyline, line",
      )) {
        const style = getComputedStyle(shape);
        for (const paint of [style.fill, style.stroke]) {
          const hex = toHex(paint);
          if (hex !== null) {
            colors.add(hex);
          }
        }
      }
      for (const text of svg.querySelectorAll("text")) {
        const content = (text.textContent ?? "").trim();
        if (content !== "") {
          texts.push(content);
        }
      }
    }
    return [{ title: panelOf(root), colors: [...colors], texts }];
  });

  // The SDK draws each point of a scatter as a square path: a plain dot about 15px, a line's marker
  // 6px, and a bubble sized by a column wider than a dot.
  const POINT_MIN = 8;
  const DOT_MAX = 24;
  const bubbles: BubbleFacts[] = [...frames, ...looseSvgs].flatMap((root) => {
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

  const past = [...document.body.querySelectorAll("*")].filter((el) => {
    if (el.closest(FRAME) !== null || (el.parentElement?.closest("svg") ?? null) !== null) {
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

  const loading = shownLoaders().length;

  const lists: ListFacts[] = [
    ...document.querySelectorAll("table, ul, ol, [role='list'], [role='table'], [role='grid']"),
  ].flatMap((el) => {
    if (el.closest(FRAME) !== null || el.closest("nav") !== null || inMetabase(el)) {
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

  const shownCells = (row: Element) => [...row.children].filter(isShown).map(cellFacts);
  const tables: TableFacts[] = [...document.querySelectorAll("table")]
    .filter((table) => isShown(table) && !inMetabase(table) && table.closest(FRAME) === null)
    .map((table) => {
      const headRow = table.querySelector("thead tr");
      const rows: RowFacts[] = [...table.querySelectorAll("tbody tr")]
        .filter(isShown)
        .slice(0, listMax)
        .map((row) => ({ height: row.getBoundingClientRect().height, cells: shownCells(row) }));
      const caption = table.querySelector("caption");
      const label =
        panelOf(table) ??
        table.getAttribute("aria-label") ??
        (caption === null ? null : textOf(caption)) ??
        "A table";
      return { label, headers: headRow === null ? [] : shownCells(headRow), rows };
    });

  const metabaseTables: MetabaseTableFacts[] = [
    ...document.querySelectorAll("[data-testid='table-root']"),
  ]
    .filter(isShown)
    .map((root) => {
      const heading = root.closest("section")?.querySelector("h1, h2, h3, h4") ?? null;
      return {
        label: heading === null ? (panelOf(root) ?? "A table") : textOf(heading),
        columns: [...root.querySelectorAll("[data-testid='header-cell']")].filter(isShown).length,
        rows: metabaseRowCount(root),
      };
    });

  const buttons: ButtonFacts[] = [...document.querySelectorAll("button")]
    .filter((button) => isShown(button) && !inMetabase(button) && button.closest(FRAME) === null)
    .map((button) => {
      const style = getComputedStyle(button);
      const text = button.innerText.trim();
      return {
        label: text === "" ? (button.getAttribute("aria-label") ?? textOf(button)) : text,
        color: toHex(style.color),
        framed: isFramed(button),
        filled: toHex(style.backgroundColor) !== null || style.backgroundImage !== "none",
      };
    });

  const SDK_TABLE = "table, [role='grid'], [role='table'], [data-testid='table-root']";
  const sdkRoots = [...document.querySelectorAll(".mb-wrapper")].filter(
    (root) =>
      root.closest(FRAME) === null &&
      (root.parentElement?.closest(".mb-wrapper") ?? null) === null &&
      root.querySelector(`${FRAME}, h1`) === null,
  );
  const regionEls = [...frames, ...sdkRoots, ...document.querySelectorAll("table")].filter(
    (el, index, all) =>
      isShown(el) &&
      all.indexOf(el) === index &&
      !(el.matches("table") && (inMetabase(el) || el.closest(FRAME) !== null)) &&
      (el.matches("table") || isBigSvg(el)),
  );
  const regions: RegionFacts[] = regionEls.map((el) => {
    const box = el.getBoundingClientRect();
    const cell = cellOf(el, regionEls);
    const cellBox = cell.getBoundingClientRect();
    const heading = cell.querySelector("h1, h2, h3, h4");
    return {
      kind: el.matches(SDK_TABLE) || el.querySelector(SDK_TABLE) !== null ? "table" : "chart",
      label: heading === null ? (panelOf(el) ?? `A ${el.tagName.toLowerCase()}`) : textOf(heading),
      top: box.top + window.scrollY,
      bottom: box.bottom + window.scrollY,
      cellTop: cellBox.top + window.scrollY,
      cellBottom: cellBox.bottom + window.scrollY,
      cellLeft: cellBox.left,
      cellRight: cellBox.right,
      section: sectionOf(cell),
    };
  });

  const clips: ClipFacts[] = [
    ...[...document.querySelectorAll("[data-testid='table-root']")]
      .filter(isShown)
      .flatMap((root) => {
        const rows = [...root.querySelectorAll("[data-testid='table-body'] [role='row']")];
        const last = rows[rows.length - 1];
        return last === undefined ? [] : [{ label: cardLabel(root), hidden: clipOf(last) }];
      }),
    ...[...document.querySelectorAll("table")]
      .filter((table) => isShown(table) && !inMetabase(table))
      .flatMap((table) => {
        const rows = [...table.querySelectorAll("tbody tr")].filter(isShown);
        const last = rows[rows.length - 1];
        return last === undefined ? [] : [{ label: cardLabel(table), hidden: clipOf(last) }];
      }),
  ];

  const legends: LegendFacts[] = [...document.querySelectorAll("[data-testid='chart-legend']")]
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

  const bars: BarFacts[] = [...document.querySelectorAll("header, [role='banner']")]
    .filter((bar) => isShown(bar) && !inMetabase(bar))
    .flatMap((bar) => {
      const fill = getComputedStyle(bar).backgroundColor;
      const color = toHex(fill);
      return color === null || !isOpaque(fill)
        ? []
        : [
            {
              label: textOf(bar).slice(0, 40),
              width: Math.round(bar.getBoundingClientRect().width),
              color,
            },
          ];
    });

  const ownButtons = [...document.querySelectorAll("button")].filter(
    (button) => isShown(button) && !inMetabase(button) && button.closest(FRAME) === null,
  );
  const buttonFills: ButtonFillFacts[] = ownButtons.flatMap((button) => {
    const style = getComputedStyle(button);
    const fill = toHex(style.backgroundColor);
    if (fill === null || !isOpaque(style.backgroundColor)) {
      return [];
    }
    const table = button.closest("table, [role='table'], [role='grid']");
    const card = table ?? cardOf(button);
    return [
      {
        label: textOf(button),
        region: card === null ? "the page" : cardLabel(card),
        fill,
        backdrop: backdropOf(button),
      },
    ];
  });
  const blankButtons = ownButtons
    .filter((button) => !drawsSomething(button))
    .map((button) => button.getAttribute("aria-label") ?? "an unnamed button");

  const pickers: PickerFacts[] = [...document.querySelectorAll("select")]
    .filter((select) => isShown(select) && !inMetabase(select) && select.closest(FRAME) === null)
    .map((select) => {
      const group = pickerGroupOf(select);
      return {
        label: select.selectedOptions[0]?.textContent?.trim() ?? textOf(select),
        chevron: chevronOf(select),
        inBar: inTopBand(select),
        steps: group !== null && group.querySelector("button") !== null,
      };
    });

  const MARK_SIZE = { min: 20, max: 40 };
  const marks: MarkFacts[] = [...document.querySelectorAll("#root *")].flatMap((el) => {
    const box = el.getBoundingClientRect();
    const square = Math.abs(box.width - box.height) <= 2;
    const sized = box.width >= MARK_SIZE.min && box.width <= MARK_SIZE.max;
    const left = box.left < window.innerWidth / 2;
    const control = el.closest("button, select, input, label") !== null;
    if (!square || !sized || !left || control || !inTopBand(el) || inMetabase(el) || !isShown(el)) {
      return [];
    }
    const fill = getComputedStyle(el).backgroundColor;
    const color = toHex(fill);
    if (color === null || !isOpaque(fill) || color === backdropOf(el)) {
      return [];
    }
    const holder = el.parentElement;
    return [
      {
        label: holder === null ? textOf(el) : textOf(holder).slice(0, 40),
        color,
        draws: drawsSomething(el),
      },
    ];
  });

  // The head of the page: the header and the KPI row name the period, and the top bar or the
  // header's first line holds its picker.
  const NAMED_BAND = 480;
  const CONTROL_BAND = 160;
  const MONTH_YEAR = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}\b/;
  const PERIOD_WORD = /month|period|week|quarter|year/i;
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
  const periodControl = [
    ...document.querySelectorAll("select, [role='listbox'], [role='combobox'], button"),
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

  const LARGE_PX = 24;
  const LARGE_BOLD_PX = 18.66;
  const BOLD = 600;
  const textPairs: TextPairFacts[] = [...document.querySelectorAll("#root *")].flatMap((el) => {
    const skipped = "svg, option, textarea, input, [disabled], [aria-disabled='true']";
    if (
      !hasOwnText(el) ||
      inMetabase(el) ||
      el.closest(FRAME) !== null ||
      el.closest(skipped) !== null
    ) {
      return [];
    }
    if (!isShown(el)) {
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
        label: textOf(el).slice(0, 40),
        color: hexOf(composite(ink, under, opacityOf(el))),
        background: hexOf(under),
        large,
      },
    ];
  });

  const looseTables = [
    ...document.querySelectorAll(
      "table, [role='table'], [role='grid'], [data-testid='table-root']",
    ),
  ]
    .filter((table) => {
      const metabase = table.matches("[data-testid='table-root']");
      return isShown(table) && (metabase || !inMetabase(table)) && table.closest(FRAME) === null;
    })
    .filter((table) => tableCardOf(table) === null)
    .map(cardLabel);

  const PANEL_MIN = { width: 240, height: 160 };
  const CHROME = "header, nav, button, [role='banner']";
  const panels: PanelFacts[] = [...document.querySelectorAll("body *")]
    .filter((el) => !inMetabase(el) && el.closest(CHROME) === null)
    .flatMap((el) => {
      const box = el.getBoundingClientRect();
      if (box.width < PANEL_MIN.width || box.height < PANEL_MIN.height || !isShown(el)) {
        return [];
      }
      const fill = getComputedStyle(el).backgroundColor;
      const color = toHex(fill);
      if (color === null || !isOpaque(fill)) {
        return [];
      }
      const backdrop = fillBehind(el);
      if (backdrop === null) {
        return [];
      }
      const heading = el.querySelector("h1, h2, h3, h4");
      const label = heading === null ? textOf(el).slice(0, 40) : textOf(heading);
      return [{ label, color, backdrop }];
    });

  const ROW_MIN_HEIGHT = 40;
  const ROWS_MIN = 3;
  const CLICKABLE = "button, a[href], [role='option'], [aria-current]";
  const rowItems = [
    ...new Set(
      [...document.querySelectorAll(CLICKABLE)]
        .filter(
          (el) =>
            isShown(el) &&
            !inMetabase(el) &&
            el.closest("header, nav, [role='tablist'], [role='banner']") === null &&
            el.getBoundingClientRect().height >= ROW_MIN_HEIGHT,
        )
        .map(itemOf),
    ),
  ];
  const rowLists: RowListFacts[] = [
    ...new Set(
      rowItems.flatMap((item) => (item.parentElement === null ? [] : [item.parentElement])),
    ),
  ].flatMap((parent) => {
    const rows = rowItems.filter((item) => item.parentElement === parent);
    const stacked = rows.every((row, index) => {
      const before = rows[index - 1];
      if (before === undefined) {
        return true;
      }
      const [above, box] = [before.getBoundingClientRect(), row.getBoundingClientRect()];
      return box.top >= above.bottom - 1 && Math.abs(box.left - above.left) < 2;
    });
    if (rows.length < ROWS_MIN || !stacked) {
      return [];
    }
    const parts = (row: Element) => [row, ...row.querySelectorAll(CLICKABLE)];
    const holders = [parent];
    for (
      let at = parent.parentElement;
      at !== null && at.childElementCount === 1;
      at = at.parentElement
    ) {
      holders.push(at);
    }
    const fills = rows.filter((row) =>
      parts(row).some((part) => toHex(getComputedStyle(part).backgroundColor) !== null),
    );
    return [
      {
        label: textOf(rows[0] ?? parent).slice(0, 40),
        rows: rows.length,
        framed: holders.some(isFramed),
        separated: rows.some((row) => parts(row).some(isRuled)),
        filled: fills.length * 2 > rows.length,
      },
    ];
  });

  // The preview mounts the app in `#root`, beside the SDK's own dev overlay, which paints its blue.
  const appRoot = document.querySelector("#root") ?? document.body;
  const uiColors = new Set<string>();
  for (const el of appRoot.querySelectorAll("*")) {
    if (
      inMetabase(el) ||
      el.closest(FRAME) !== null ||
      el.closest("svg") !== null ||
      !isShown(el)
    ) {
      continue;
    }
    const style = getComputedStyle(el);
    const paints = [
      isOpaque(style.backgroundColor) ? style.backgroundColor : "transparent",
      ...["top", "right", "bottom", "left"]
        .filter((side) => Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0)
        .map((side) => style.getPropertyValue(`border-${side}-color`)),
      hasOwnText(el) ? style.color : "transparent",
    ];
    for (const paint of paints) {
      const hex = toHex(paint);
      if (hex !== null) {
        uiColors.add(hex);
      }
    }
  }

  return {
    view,
    viewportWidth,
    pageWidth: document.documentElement.scrollWidth,
    overflowing,
    charts,
    bodyText: document.body.innerText,
    loading,
    lists,
    tables,
    metabaseTables,
    buttons,
    regions,
    panels,
    rowLists,
    uiColors: [...uiColors],
    clips,
    legends,
    bars,
    buttonFills,
    blankButtons,
    pickers,
    marks,
    bubbles,
    periodNamed: named.length === 0 ? null : named[0],
    periodControl,
    textPairs,
    looseTables,
  };
}
