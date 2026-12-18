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

function isOwn(el: Element): boolean {
  return isShown(el) && !inMetabase(el) && !inFrame(el);
}

export function channelsOf(color: string): number[] | null {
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
  const text = (el instanceof HTMLElement ? el.innerText : (el.textContent ?? ""))
    .replace(/\s+/g, " ")
    .trim();
  return text === "" ? `<${el.tagName.toLowerCase()}>` : text;
}

function labelOf(el: Element): string {
  return textOf(el).slice(0, 40);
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

function scrollsOrFixed(el: Element): boolean {
  const style = getComputedStyle(el);
  return style.position === "fixed" || style.overflowX === "auto" || style.overflowX === "scroll";
}

function hasOwnText(el: Element): boolean {
  return [...el.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
  );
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
  return labelOf(el);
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
// ("Loading…", "Loading orders..."), never copy that names a loading dock.
function shownLoaders(): Element[] {
  const LOADING_TEXT = /^loading(?:(?:\s[^.…]{1,40})?(?:…|\.{3}))?$/i;
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const saying: Element[] = [];
  for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
    if (LOADING_TEXT.test((node.textContent ?? "").trim()) && node.parentElement !== null) {
      saying.push(node.parentElement);
    }
  }
  const loaders = [
    ...document.querySelectorAll(
      '[class*="skeleton"], [data-slot="skeleton"], [aria-busy="true"], [role="progressbar"]:not([aria-valuenow]), [data-testid="loading-indicator"], [data-testid="loading-spinner"], .animate-spin',
    ),
    ...saying,
  ].filter(isShown);
  return loaders.filter((el) => !loaders.some((other) => other !== el && other.contains(el)));
}

export const PAGE_HELPERS = {
  isShown,
  inMetabase,
  inFrame,
  isOwn,
  channelsOf,
  hexOf,
  toHex,
  panelOf,
  textOf,
  labelOf,
  headingIn,
  isBigSvg,
  scrollsOrFixed,
  hasOwnText,
  cardLabel,
  composite,
  groundOf,
  opacityOf,
  shownLoaders,
};

export type PageHelpers = typeof PAGE_HELPERS;
