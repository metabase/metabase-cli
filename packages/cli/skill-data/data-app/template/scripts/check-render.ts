// check:render never clicks, types or hovers: only what the page runs on its own runs, an action
// the app runs at mount included, once in each view.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

import { chromium } from "@playwright/test";
import type { Browser, Page, Request } from "@playwright/test";

import { tokens } from "../src/kit/tokens";
import { briefPlaybook } from "./design-rules";
import { checkRender, formatRenderFinding } from "./render-rules";
import { collectFacts, pageScript } from "./page-facts";
import type { ViewFacts, ViewName } from "./page-facts";
import { brandPairs } from "./render/low-contrast";

const APP_DIR = join(import.meta.dirname, "..");
const OUT_DIR = ".render";
// `npm run dev` writes the URL it bound to here (vite.config.ts): Vite moves past 5174 when another
// app's preview holds it, so a fixed default would open someone else's app.
const DEV_URL_FILE = ".dev-url";
const BRIEF_FILE = "BRIEF.md";
const VIEWS: Record<ViewName, { width: number; height: number }> = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
// The page has settled once nothing it draws has changed, no loader shows and no request has opened
// or closed for this long, with none open. Past the cap, whatever still loads is reported as stuck.
const SETTLE_STABLE_MS = 2_000;
const SETTLE_POLL_MS = 500;
const SETTLE_MAX_MS = 60_000;
const NAVIGATION_TIMEOUT_MS = 30_000;
// A model refuses an image taller than 8,000 px, and the shot stays a little under that.
const MAX_SHOT_HEIGHT = 7_900;
const EXIT_CANNOT_RUN = 2;

function fingerprint(page: Page): Promise<string> {
  return page.evaluate(() => {
    const text = document.body.innerText;
    const busy = /\bloading\b/i.test(text) || globalThis.dataAppPage.shownLoaders().length > 0;
    return `${busy}|${text.length}|${document.querySelectorAll("*").length}`;
  });
}

// The page's open requests, and when one last opened or closed. An event stream stays open for as
// long as the page does, so it is no request to wait on.
interface Traffic {
  open: Set<Request>;
  changedAt: number;
}

// The preview polls its own diagnostics feed every couple of seconds: its traffic, not the app's.
const PREVIEW_FEED_PATH = "/__data-app/";

function watchTraffic(page: Page, url: string): Traffic {
  const traffic: Traffic = { open: new Set(), changedAt: Date.now() };
  const previewFeed = new URL(PREVIEW_FEED_PATH, url).href;
  page.on("request", (request) => {
    if (request.resourceType() !== "eventsource" && !request.url().startsWith(previewFeed)) {
      traffic.open.add(request);
      traffic.changedAt = Date.now();
    }
  });
  const close = (request: Request) => {
    if (traffic.open.delete(request)) {
      traffic.changedAt = Date.now();
    }
  };
  page.on("requestfinished", close);
  page.on("requestfailed", close);
  return traffic;
}

async function settle(page: Page, traffic: Traffic): Promise<void> {
  const deadline = Date.now() + SETTLE_MAX_MS;
  let last = "";
  let stableSince = Date.now();
  while (Date.now() < deadline) {
    const print = await fingerprint(page);
    if (print !== last) {
      last = print;
      stableSince = Date.now();
    }
    const quietFor = Date.now() - Math.max(stableSince, traffic.changedAt);
    const idle = !print.startsWith("true") && traffic.open.size === 0;
    if (idle && quietFor >= SETTLE_STABLE_MS) {
      return;
    }
    await wait(SETTLE_POLL_MS);
  }
}

interface ViewRead {
  facts: ViewFacts;
  shotError: string | null;
}

function firstLine(error: unknown): string {
  return String(error).split("\n")[0];
}

async function readView(browser: Browser, url: string, view: ViewName): Promise<ViewRead> {
  const mobile = view === "mobile";
  const context = await browser.newContext({
    viewport: VIEWS[view],
    isMobile: mobile,
    hasTouch: mobile,
  });
  await context.addInitScript(pageScript());
  const page = await context.newPage();
  const traffic = watchTraffic(page, url);
  const response = await page.goto(url, { waitUntil: "load", timeout: NAVIGATION_TIMEOUT_MS });
  if (response !== null && !response.ok()) {
    throw new Error(`it answered HTTP ${response.status()}`);
  }
  await settle(page, traffic);
  // Read before the screenshot: a full-page shot resizes the page, and charts lay out again.
  const facts = await page.evaluate(collectFacts, { view });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const clip = { x: 0, y: 0, width: VIEWS[view].width, height: Math.min(height, MAX_SHOT_HEIGHT) };
  // A shot that times out, on fonts from an instance that never answers, keeps the facts read.
  const shotError = await page
    .screenshot({ path: join(APP_DIR, OUT_DIR, `${view}.png`), fullPage: true, clip })
    .then(
      () => null,
      (error: unknown) => `${OUT_DIR}/${view}.png was not taken: ${firstLine(error)}`,
    );
  await context.close();
  return { facts, shotError };
}

function cannotRun(message: string): void {
  process.stderr.write(`check:render: ${message}\n`);
  process.exitCode = EXIT_CANNOT_RUN;
}

function readDevUrl(): string | null {
  const path = join(APP_DIR, DEV_URL_FILE);
  return existsSync(path) ? readFileSync(path, "utf8").trim() : null;
}

function readBrief(): string | null {
  const path = join(APP_DIR, BRIEF_FILE);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

async function main(): Promise<void> {
  let url: string | null;
  try {
    url = process.argv[2] ?? readDevUrl();
    mkdirSync(join(APP_DIR, OUT_DIR), { recursive: true });
  } catch (error) {
    cannotRun(`couldn't read ${DEV_URL_FILE} or make ${OUT_DIR}/: ${firstLine(error)}`);
    return;
  }
  if (url === null) {
    cannotRun(
      `no preview to open: start \`npm run dev\` in this app, which writes its URL to ${DEV_URL_FILE}, or pass the preview's URL: \`npm run check:render -- <url>\`.`,
    );
    return;
  }
  const browser = await chromium.launch().catch((error: unknown) => {
    cannotRun(
      `no browser to open the page: run \`npx playwright install chromium\`, then this again. ${firstLine(error)}`,
    );
    return null;
  });
  if (browser === null) {
    return;
  }
  try {
    const reads = [await readView(browser, url, "desktop"), await readView(browser, url, "mobile")];
    const findings = checkRender(
      reads.map((read) => read.facts),
      { brand: brandPairs(tokens), playbook: briefPlaybook(readBrief()) },
    );
    const shotErrors = reads.flatMap((read) => (read.shotError === null ? [] : [read.shotError]));
    for (const shotError of shotErrors) {
      process.stderr.write(`check:render: ${shotError}\n`);
    }
    const shots =
      shotErrors.length === 0
        ? `Screenshots: ${OUT_DIR}/desktop.png and ${OUT_DIR}/mobile.png.`
        : "Some screenshots were not taken (above).";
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
    cannotRun(`couldn't read ${url}: is \`npm run dev\` running there? ${firstLine(error)}`);
  } finally {
    await browser.close();
  }
}

await main();
