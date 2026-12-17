// The helpers each rule's facts read the page with. They run in the page, where `pageScript`
// (scripts/page-facts.ts) sets each on its global, so each reaches nothing outside its own body and
// the helpers here. A rule's facts take them as their `page`.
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

// An OKLab color's sRGB channels, 0 to 255, clipped to the gamut (Ottosson's matrices).
function fromOklab(lightness: number, a: number, b: number): number[] {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return linear.map((channel) => {
    const clipped = Math.min(1, Math.max(0, channel));
    const encoded = clipped <= 0.0031308 ? clipped * 12.92 : 1.055 * clipped ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255);
  });
}

// A color's channels and alpha, 0 to 255 and 0 to 1, from `rgb()`, `rgba()`, the
// `color(srgb …)` of a `color-mix()`, or `oklch()` and `oklab()`, Tailwind's own; null for a color
// it can't read.
export function channelsOf(color: string): number[] | null {
  const ok =
    /^(oklch|oklab)\(([-\d.e]+|none)(%?) ([-\d.e]+|none) ([-\d.e]+|none)(?: \/ ([\d.]+))?\)$/.exec(
      color,
    );
  if (ok !== null) {
    const [lightness, second, third] = [ok[2], ok[4], ok[5]].map((part) =>
      part === "none" ? 0 : Number(part),
    );
    const l = ok[3] === "%" ? lightness / 100 : lightness;
    const radians = (third * Math.PI) / 180;
    const [a, b] =
      ok[1] === "oklch"
        ? [second * Math.cos(radians), second * Math.sin(radians)]
        : [second, third];
    return [...fromOklab(l, a, b), Number(ok[6] ?? "1")];
  }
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

// The skeletons and spinners on screen, Metabase's and the app's, each counted once.
function shownLoaders(): Element[] {
  const loaders = [
    ...document.querySelectorAll(
      '[class*="skeleton"], [data-slot="skeleton"], [aria-busy="true"], [role="progressbar"]:not([aria-valuenow]), [data-testid="loading-indicator"], [data-testid="loading-spinner"]',
    ),
  ].filter(isShown);
  return loaders.filter((el) => !loaders.some((other) => other !== el && other.contains(el)));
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

// Runs in the page, through Playwright: the loaders still on screen.
export function loaderCount(): number {
  return shownLoaders().length;
}

export const PAGE_HELPERS = {
  isShown,
  inMetabase,
  inFrame,
  isOwn,
  fromOklab,
  channelsOf,
  hexOf,
  panelOf,
  textOf,
  labelOf,
  headingIn,
  scrollsOrFixed,
  hasOwnText,
  cardLabel,
  composite,
  groundOf,
  opacityOf,
  shownLoaders,
  metabaseRowCount,
};

export type PageHelpers = typeof PAGE_HELPERS;
