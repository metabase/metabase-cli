// `npm run check:render [url]`: opens the running preview (`npm run dev`) at a desktop and a phone
// width, reads what the page drew, and holds it to scripts/render-rules.ts. Prints one `FAIL` line
// per finding with its fix, exits 1 when there is any, and leaves both screenshots in `.render/`.
// It reads the page only: it never clicks, so no action runs.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

import { chromium } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

import { tokens } from "../src/tokens";
import { LIST_PAGE_MAX, checkRender, formatRenderFinding } from "./render-rules";
import type { ChartFacts, ListFacts, ViewFacts, ViewName } from "./render-rules";

const DEFAULT_URL = "http://localhost:5174/";
const OUT_DIR = ".render";
const VIEWS: Record<ViewName, { width: number; height: number }> = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
// The page counts as drawn once it keeps the same text, charts and size this long with no
// "Loading" on it; past the cap, whatever still loads is reported as stuck.
const SETTLE_STABLE_MS = 2_000;
const SETTLE_POLL_MS = 500;
const SETTLE_MAX_MS = 60_000;
const NAVIGATION_TIMEOUT_MS = 30_000;
// A judge or a model reading the shot refuses an image taller than this.
const MAX_SHOT_HEIGHT = 7_900;
// The exit code for a check that couldn't run, apart from one that found something.
const EXIT_CANNOT_RUN = 2;

interface CollectArgs {
  view: ViewName;
  listMax: number;
}

// The helpers `collectFacts` calls in the page. They run there, installed by `readView`, so each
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

// Runs in the page, so it reaches only its own body and the helpers above.
function collectFacts({ view, listMax }: CollectArgs): ViewFacts {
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

async function fingerprint(page: Page): Promise<string> {
  return page.evaluate(() => {
    const text = document.body.innerText;
    const charts = document.querySelectorAll("svg, canvas").length;
    return `${/loading/i.test(text)}|${text.length}|${charts}|${document.querySelectorAll("*").length}`;
  });
}

async function settle(page: Page): Promise<void> {
  const deadline = Date.now() + SETTLE_MAX_MS;
  let last = "";
  let stableSince = Date.now();
  while (Date.now() < deadline) {
    const print = await fingerprint(page);
    if (print !== last) {
      last = print;
      stableSince = Date.now();
    } else if (!print.startsWith("true") && Date.now() - stableSince >= SETTLE_STABLE_MS) {
      return;
    }
    await wait(SETTLE_POLL_MS);
  }
}

async function readView(browser: Browser, url: string, view: ViewName): Promise<ViewFacts> {
  const mobile = view === "mobile";
  const context = await browser.newContext({
    viewport: VIEWS[view],
    isMobile: mobile,
    hasTouch: mobile,
  });
  // tsx names every function it compiles through a `__name` helper the page doesn't have.
  await context.addInitScript("globalThis.__name = (target) => target;");
  await context.addInitScript(PAGE_HELPERS.map(String).join("\n"));
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "load", timeout: NAVIGATION_TIMEOUT_MS });
  await settle(page);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const clip = { x: 0, y: 0, width: VIEWS[view].width, height: Math.min(height, MAX_SHOT_HEIGHT) };
  await page.screenshot({ path: join(OUT_DIR, `${view}.png`), fullPage: true, clip });
  const facts = await page.evaluate(collectFacts, { view, listMax: LIST_PAGE_MAX });
  await context.close();
  return facts;
}

function cannotRun(message: string): void {
  process.stderr.write(`check:render: ${message}\n`);
  process.exitCode = EXIT_CANNOT_RUN;
}

async function main(): Promise<void> {
  const url = process.argv[2] ?? process.env.PLAYWRIGHT_BASE_URL ?? DEFAULT_URL;
  mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch().catch((error: unknown) => {
    cannotRun(
      `no browser to open the page: run \`npx playwright install chromium\`, then this again. ${String(error).split("\n")[0]}`,
    );
    return null;
  });
  if (browser === null) {
    return;
  }
  try {
    const views = [await readView(browser, url, "desktop"), await readView(browser, url, "mobile")];
    const findings = checkRender(views, tokens);
    const shots = `Screenshots: ${OUT_DIR}/desktop.png and ${OUT_DIR}/mobile.png.`;
    if (findings.length === 0) {
      process.stdout.write(`check:render: no findings at ${url}. ${shots}\n`);
      return;
    }
    process.stdout.write(`${findings.map(formatRenderFinding).join("\n")}\n`);
    process.stdout.write(
      `\ncheck:render: ${findings.length} FAIL${findings.length === 1 ? "" : "s"} at ${url}. ${shots} Fix each one and run it again.\n`,
    );
    process.exitCode = 1;
  } catch (error) {
    cannotRun(
      `couldn't read ${url}: is \`npm run dev\` running there? ${String(error).split("\n")[0]}`,
    );
  } finally {
    await browser.close();
  }
}

await main();
