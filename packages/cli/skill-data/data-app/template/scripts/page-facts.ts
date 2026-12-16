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

// Whether a chart's text is drawn turned, as Metabase turns category labels that don't fit flat.
function isTurned(text: Element): boolean {
  const matrix = text instanceof SVGGraphicsElement ? text.getCTM() : null;
  return matrix !== null && Math.abs(matrix.b) > 0.01;
}

// A box drawn as a card: the kit's `Card`, or a rounded element with a border on every side or a
// ground of its own over its parent's. Controls, tables and charts hold none.
function isCard(el: Element): boolean {
  if (el.matches("[data-slot='card']")) {
    return isShown(el);
  }
  const inside = "svg, table, [role='table'], [role='grid'], button, a, input, select, textarea";
  if (el.closest(inside) !== null || !isShown(el)) {
    return false;
  }
  const style = getComputedStyle(el);
  if (Number.parseFloat(style.borderTopLeftRadius) <= 0) {
    return false;
  }
  const bordered = ["top", "right", "bottom", "left"].every(
    (side) =>
      Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 &&
      toHex(style.getPropertyValue(`border-${side}-color`)) !== null,
  );
  if (bordered) {
    return true;
  }
  const fill = channelsOf(style.backgroundColor);
  const under = el.parentElement === null ? null : groundOf(el.parentElement);
  return fill !== null && fill[3] >= 1 && under !== null && hexOf(fill) !== hexOf(under);
}

// The nearest card around `el`, itself included; null outside every card.
function cardOf(el: Element): Element | null {
  for (let at: Element | null = el; at !== null && at !== document.body; at = at.parentElement) {
    if (isCard(at)) {
      return at;
    }
  }
  return null;
}

// What a card is called: its panel, its first heading, or its first words.
function nameOfCard(card: Element): string {
  return panelOf(card) ?? headingIn(card) ?? labelOf(card);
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
  panelOf,
  textOf,
  labelOf,
  headingIn,
  isBigSvg,
  paintOf,
  filledBoxOf,
  isTurned,
  isCard,
  cardOf,
  nameOfCard,
  scrollsOrFixed,
  hasOwnText,
  cardLabel,
  composite,
  groundOf,
  opacityOf,
  drawsSomething,
  shownLoaders,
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
    const turned: string[] = [];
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
          if (isTurned(text)) {
            turned.push(content);
          }
        }
      }
    }
    return [{ title: panelOf(root), colors: [...colors], texts, turned, marks }];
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

  // The cards that hold two lists or more of the app's own: tables, and term lists of a few rows.
  const LIST = "table, [role='table'], [role='grid'], dl";
  const listsByCard = new Map<Element, number>();
  for (const list of document.querySelectorAll(LIST)) {
    const nested = (list.parentElement?.closest(LIST) ?? null) !== null;
    if (nested || inFrame(list) || inMetabase(list) || !isShown(list)) {
      continue;
    }
    const rows = list.matches("dl")
      ? list.querySelectorAll("dt").length
      : list.querySelectorAll("tbody tr, [role='row']").length;
    const card = list.parentElement === null ? null : cardOf(list.parentElement);
    if (rows >= 2 && card !== null) {
      listsByCard.set(card, (listsByCard.get(card) ?? 0) + 1);
    }
  }
  const cardLists = [...listsByCard]
    .filter(([, count]) => count >= 2)
    .map(([card, count]) => ({ label: nameOfCard(card), lists: count }));

  // Cards of one shape repeated as a wall of records, each a third of the screen wide or less: how
  // many, and the most pieces of text one holds of its own, left out its controls', its tables' and
  // any inner card's. A page's panels, stacked full width, are no wall.
  const WALL_MIN = 3;
  const WALL_CARD_SHARE = 1 / 3;
  const UNCOUNTED =
    "button, a, input, select, textarea, [role='button'], [role='tab'], svg, table, [role='table'], [role='grid']";
  const walls = new Map<string, Element[]>();
  const shown = [...document.querySelectorAll("#root *")].filter(
    (el) =>
      !inMetabase(el) &&
      !inFrame(el) &&
      isCard(el) &&
      el.getBoundingClientRect().width <= viewportWidth * WALL_CARD_SHARE,
  );
  const ids = new Map<Element, number>();
  for (const card of shown) {
    const parent = card.parentElement;
    if (parent === null) {
      continue;
    }
    const id = ids.get(parent) ?? ids.size;
    ids.set(parent, id);
    const shape = [...card.children].map((child) => child.tagName).join(",");
    const key = `${id} ${card.tagName} ${card.getAttribute("class") ?? ""} ${shape}`;
    walls.set(key, [...(walls.get(key) ?? []), card]);
  }
  const cardWalls = [...walls.values()]
    .filter((cards) => cards.length >= WALL_MIN)
    .map((cards) => {
      const pieces = cards.map(
        (card) =>
          [card, ...card.querySelectorAll("*")].filter(
            (el) =>
              hasOwnText(el) &&
              isShown(el) &&
              el.closest(UNCOUNTED) === null &&
              cardOf(el) === card,
          ).length,
      );
      // Named for the card around the wall, such as its panel, else for the wall itself.
      const wall = cards[0].parentElement ?? cards[0];
      const around = wall.parentElement === null ? null : cardOf(wall.parentElement);
      return {
        label: nameOfCard(around ?? wall),
        cards: cards.length,
        pieces: Math.max(...pieces),
      };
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

  // The head of the page: the header and the KPI row name the period.
  const NAMED_BAND = 480;
  const MONTH_YEAR = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}\b/;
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
      return [{ label, end, lastDate, unit: el.getAttribute("data-window-unit") }];
    },
  );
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
    cardLists,
    cardWalls,
    legends,
    blankButtons,
    bubbles,
    // The first month the header or the KPI row names ("Apr 2026"), or null when they name none.
    periodNamed: named.length === 0 ? null : named[0],
    windows,
    textPairs,
  };
}
