// Each helper runs in the page, set on its global by `pageScript`, so it reaches nothing outside its
// own body and the helpers here.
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

// The preview's diagnostics toggle, which the preview mounts on the body beside the app's root.
function inPreview(el: Element): boolean {
  const toggle = "button[title='Data app diagnostics']";
  return [...document.body.children].some(
    (host) => host.contains(el) && host.querySelector(toggle) !== null,
  );
}

function isOwn(el: Element): boolean {
  return isShown(el) && !inMetabase(el) && !inFrame(el) && !inPreview(el);
}

function channelsOf(color: string): number[] | null {
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color);
  if (rgb !== null) {
    return [rgb[1], rgb[2], rgb[3], rgb[4] ?? "1"].map(Number);
  }
  // Chrome computes `oklch()` (Tailwind's palette) and a `color-mix()` in their own space: a canvas
  // pixel holds any color as sRGB.
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  if (context === null) {
    return null;
  }
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue, alpha / 255];
}

function hexOf(channels: number[]): string {
  return `#${channels
    .slice(0, 3)
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("")}`;
}

function toHex(color: string): string | null {
  const channels = channelsOf(color);
  return channels === null || channels[3] === 0 ? null : hexOf(channels.map(Math.round));
}

function panelOf(el: Element): string | null {
  return el.closest("section[aria-label]")?.getAttribute("aria-label") ?? null;
}

function textOf(el: Element): string {
  const text = (el instanceof HTMLElement ? el.innerText : el.textContent)
    .replace(/\s+/g, " ")
    .trim();
  return text === "" ? `<${el.tagName.toLowerCase()}>` : text;
}

function headingIn(el: Element): string | null {
  const heading = el.querySelector("h1, h2, h3, h4");
  return heading === null ? null : textOf(heading);
}

// Smaller than 120 by 80, an svg is an icon, not a chart.
function isBigSvg(svg: Element): boolean {
  const rect = svg.getBoundingClientRect();
  return rect.width >= 120 && rect.height >= 80;
}

// A card an app draws itself is a rounded box bordered all round or on a ground of its own; a badge,
// a pill or a choice's chip is not.
function isCard(el: Element): boolean {
  if (el.matches("[data-slot='card']")) {
    return isShown(el);
  }
  const CARD_HEIGHT_MIN = 40;
  const inside =
    "svg, table, [role='table'], [role='grid'], button, input, select, textarea, label, [role='radio'], [role='option'], [role='checkbox'], [role='switch'], [role='tab']";
  if (el.closest(inside) !== null || el.matches("a, [data-slot='badge']") || !isShown(el)) {
    return false;
  }
  const style = getComputedStyle(el);
  if (
    Number.parseFloat(style.borderTopLeftRadius) <= 0 ||
    style.display.startsWith("inline") ||
    el.getBoundingClientRect().height < CARD_HEIGHT_MIN
  ) {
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

function cardOf(el: Element): Element | null {
  for (let at: Element | null = el; at !== null && at !== document.body; at = at.parentElement) {
    if (isCard(at)) {
      return at;
    }
  }
  return null;
}

// A card's title: its first heading shown, not one of a card inside it.
function titleOf(card: Element): Element | null {
  const heading = [
    ...card.querySelectorAll(
      "h1, h2, h3, h4, h5, h6, [role='heading'], [data-slot='card-title'], [data-slot='card-header']",
    ),
  ].find((el) => isShown(el) && cardOf(el) === card);
  return heading ?? null;
}

// A row opened by a box that ends at `start` takes in each box that starts above its end, which may
// push the end down: a control set beside a title, and then a caption under the title that starts
// above the control's end.
function rowEnd(start: number, boxes: DOMRect[]): number {
  // A box's edge may land a fraction of a pixel off the one it lines up with.
  const SLACK = 1;
  let end = start;
  for (let grown = true; grown; ) {
    const reach = Math.max(
      end,
      ...boxes.filter((box) => box.top < end - SLACK).map((box) => box.bottom),
    );
    grown = reach > end;
    end = reach;
  }
  return end;
}

// A card's name: its own first heading or `CardTitle` shown, not a nested card's, nor the whole
// `CardHeader` `titleOf` can give, which runs a title and its description together.
function nameOfCard(card: Element): string {
  const heading = [
    ...card.querySelectorAll("h1, h2, h3, h4, h5, h6, [role='heading'], [data-slot='card-title']"),
  ].find((el) => isShown(el) && cardOf(el) === card);
  return panelOf(card) ?? (heading === undefined ? textOf(card) : textOf(heading));
}

// Metabase turns category labels that don't fit flat, each anchored at its tick. ECharts turns a
// y axis's title too, a quarter, centred on the axis.
function isTurned(text: Element): boolean {
  const NONE = 0.01;
  const matrix = text instanceof SVGGraphicsElement ? text.getCTM() : null;
  if (matrix === null || Math.abs(matrix.b) <= NONE) {
    return false;
  }
  return Math.abs(matrix.a) > NONE || text.getAttribute("text-anchor") !== "middle";
}

function chartRoots(): Element[] {
  const frames = [...document.querySelectorAll('[class*="chartFrame"]')];
  const looseSvgs = [...document.querySelectorAll("svg")].filter(
    (svg) =>
      !inFrame(svg) &&
      (svg.parentElement === null || svg.parentElement.closest("svg") === null) &&
      isBigSvg(svg),
  );
  return [...frames, ...looseSvgs];
}

// The longest run of whole pixels across `length` that no span covers.
function emptiestRun(length: number, spans: number[][]): number {
  const hit = Array.from({ length: Math.max(0, Math.ceil(length)) }, () => false);
  for (const [start, end] of spans) {
    for (let at = Math.max(0, Math.floor(start)); at < Math.min(hit.length, end); at += 1) {
      hit[at] = true;
    }
  }
  let run = 0;
  let longest = 0;
  for (const covered of hit) {
    run = covered ? 0 : run + 1;
    longest = Math.max(longest, run);
  }
  return longest;
}

interface Span {
  left: number;
  width: number;
}

// An element's box inside its padding, across.
function innerSpan(el: Element): Span {
  const box = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  const left = box.left + Number.parseFloat(style.paddingLeft);
  return { left, width: box.right - Number.parseFloat(style.paddingRight) - left };
}

interface TextLine {
  box: DOMRect;
  el: Element;
  text: string;
}

// Each line of the app's own text that shows, outside an option, a script or a style, with the
// element that holds it and the text it is part of.
function ownTextLines(): TextLine[] {
  const lines: TextLine[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const el = node.parentElement;
    const text = (node.textContent ?? "").replace(/\s+/g, " ").trim();
    if (el === null || text === "" || !isOwn(el) || el.closest("option, script, style") !== null) {
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const box of range.getClientRects()) {
      if (box.width > 0 && box.height > 0) {
        lines.push({ box, el, text });
      }
    }
  }
  return lines;
}

// Where an error shows: inside Metabase's own components and the kit's alerts, never in the app's
// data, whose rows may say the same words. A card may be the alert itself, as a page notice is.
function errorRegions(within: Document | Element): Element[] {
  const REGION = '.mb-wrapper, [role="alert"]';
  const own = within instanceof Element && within.matches(REGION) ? [within] : [];
  return [...own, ...within.querySelectorAll(REGION)];
}

// A figure alone: an amount, a count or a share, with no words around it.
function isFigure(text: string): boolean {
  return /^[-−+]?[$€£¥]?[\d.,]+[%kKmM]?$/.test(text.trim());
}

// A figure leading its line, with at most a unit and a few words after it: "493.95 kg", "25.14 kg
// under threshold". A number inside a sentence or a heading is none.
function isQuantity(text: string): boolean {
  return /^[-−+]?[$€£¥]?[\d.,]+[%kKmM]?(?:\s+[\p{L}'’]+){0,3}$/u.test(text.trim());
}

function controlSelector(): string {
  return "input:not([type='hidden']), select, textarea, button, [role='button'], [role='combobox']";
}

// Two boxes that share some height sit side by side; some width, one over the other.
function sideBySide(a: DOMRect, b: DOMRect): boolean {
  return Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
}

function overUnder(a: DOMRect, b: DOMRect): boolean {
  return Math.min(a.right, b.right) > Math.max(a.left, b.left);
}

function middleOf(box: DOMRect): number {
  return (box.top + box.bottom) / 2;
}

interface Edges {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function overlaps(a: Edges, b: Edges): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

// What runs past the screen's edge stays in reach inside a pane that scrolls sideways, one holding a
// table or one that scrolls no other way, and in a fixed bar, toast or drawer. A pane that scrolls
// down, as a page's column may, and a fixed shell over half the screen or more hold the page itself.
function scrollsOrFixed(el: Element): boolean {
  const SLACK = 1;
  const style = getComputedStyle(el);
  if (style.overflowX === "auto" || style.overflowX === "scroll") {
    const holdsTable = el.querySelector("table, [role='table'], [role='grid']") !== null;
    return holdsTable || el.scrollHeight <= el.clientHeight + SLACK;
  }
  if (style.position !== "fixed") {
    return false;
  }
  const box = el.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const across = Math.max(0, Math.min(box.right, clientWidth) - Math.max(box.left, 0));
  const down = Math.max(0, Math.min(box.bottom, clientHeight) - Math.max(box.top, 0));
  return across * down < (clientWidth * clientHeight) / 2;
}

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent)
    .join("");
}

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
  return textOf(el);
}

function composite(top: number[], under: number[], opacity: number): number[] {
  const alpha = top[3] * opacity;
  const mixed = [0, 1, 2].map((at) => Math.round(top[at] * alpha + under[at] * (1 - alpha)));
  return [...mixed, 1];
}

// Null over an image or a gradient, which no one fill stands for.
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

function opacityOf(el: Element): number {
  let opacity = 1;
  for (let at: Element | null = el; at !== null; at = at.parentElement) {
    opacity *= Number(getComputedStyle(at).opacity);
  }
  return opacity;
}

// A loader is a marked placeholder, a spinning icon, or a line that says only that it loads
// ("Loading…", "Loading orders..."), never copy that names a loading dock. A placeholder's class
// names a skeleton ("skeleton", "kpi-skeleton", a CSS module's "_skeleton_1v2rq_67"), and one that
// only mentions it ("no-skeleton-gap") doesn't.
function shownLoaders(): Element[] {
  const LOADING_TEXT = /^loading(?:(?:\s[^.…]{1,40})?(?:…|\.{3}))?$/i;
  const SKELETON_CLASS = /skeleton(?:_[\w-]+_\d+)?$/i;
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const saying: Element[] = [];
  for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
    if (LOADING_TEXT.test((node.textContent ?? "").trim()) && node.parentElement !== null) {
      saying.push(node.parentElement);
    }
  }
  const skeletons = [...document.querySelectorAll('[class*="keleton"]')].filter((el) =>
    [...el.classList].some((name) => SKELETON_CLASS.test(name)),
  );
  const loaders = [
    ...document.querySelectorAll(
      '[data-slot="skeleton"], [aria-busy="true"], [role="progressbar"]:not([aria-valuenow]), [data-testid="loading-indicator"], [data-testid="loading-spinner"], .animate-spin',
    ),
    ...skeletons,
    ...saying,
  ].filter(isShown);
  return loaders.filter((el) => !loaders.some((other) => other !== el && other.contains(el)));
}

export const PAGE_HELPERS = {
  isShown,
  inMetabase,
  inFrame,
  inPreview,
  isOwn,
  channelsOf,
  hexOf,
  toHex,
  panelOf,
  textOf,
  headingIn,
  isCard,
  cardOf,
  titleOf,
  rowEnd,
  nameOfCard,
  isBigSvg,
  isTurned,
  chartRoots,
  overlaps,
  sideBySide,
  overUnder,
  middleOf,
  emptiestRun,
  innerSpan,
  ownTextLines,
  errorRegions,
  isFigure,
  isQuantity,
  controlSelector,
  scrollsOrFixed,
  ownText,
  cardLabel,
  composite,
  groundOf,
  opacityOf,
  shownLoaders,
};

export type PageHelpers = typeof PAGE_HELPERS;
