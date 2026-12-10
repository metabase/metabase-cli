// What `npm run check:render` reads in the page: `collectFacts` runs there, through Playwright,
// with the helpers `pageScript` installs first.
import type { ChartFacts, ListFacts, ViewFacts, ViewName } from "./render-rules";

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

function toHex(color: string): string | null {
  const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color);
  if (match === null || match[4] === "0") {
    return null;
  }
  const channels = [match[1], match[2], match[3]].map((channel) =>
    Number(channel).toString(16).padStart(2, "0"),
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

const PAGE_HELPERS = [isShown, toHex, panelOf, textOf, isBigSvg, scrollsOrFixed];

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

  const loaders = [
    ...document.querySelectorAll(
      '[class*="skeleton"], [aria-busy="true"], [role="progressbar"], [data-testid="loading-indicator"], [data-testid="loading-spinner"]',
    ),
  ].filter(isShown);
  const loading = loaders.filter(
    (el) => !loaders.some((other) => other !== el && other.contains(el)),
  ).length;

  const lists: ListFacts[] = [
    ...document.querySelectorAll("table, ul, ol, [role='list'], [role='table'], [role='grid']"),
  ].flatMap((el) => {
    if (el.closest(FRAME) !== null || el.closest("nav") !== null) {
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

  return {
    view,
    viewportWidth,
    pageWidth: document.documentElement.scrollWidth,
    overflowing,
    charts,
    bodyText: document.body.innerText,
    loading,
    lists,
  };
}
