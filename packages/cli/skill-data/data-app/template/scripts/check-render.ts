// check:render never clicks, types or hovers: only what the page runs on its own runs, an action
// the app runs at mount included, once in each view.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

import { chromium } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

import { tokens } from "../src/kit/tokens";
import { briefPlaybook } from "./design-rules";
import { checkRender, formatRenderFinding } from "./render-rules";
import { collectFacts, pageScript } from "./page-facts";
import type { ViewFacts, ViewName } from "./page-facts";
import { brandPairs } from "./render/low-contrast";

const OUT_DIR = ".render";
// `npm run dev` writes the URL it bound to here (vite.config.ts): Vite moves past 5174 when another
// app's preview holds it, so a fixed default would open someone else's app.
const DEV_URL_FILE = ".dev-url";
const BRIEF_FILE = "BRIEF.md";
const VIEWS: Record<ViewName, { width: number; height: number }> = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
// Past the cap, whatever still loads is reported as stuck.
const SETTLE_STABLE_MS = 2_000;
const SETTLE_POLL_MS = 500;
const SETTLE_MAX_MS = 60_000;
const NAVIGATION_TIMEOUT_MS = 30_000;
// A judge or a model reading the shot refuses an image taller than this.
const MAX_SHOT_HEIGHT = 7_900;
const EXIT_CANNOT_RUN = 2;

function fingerprint(page: Page): Promise<string> {
  return page.evaluate(() => {
    const text = document.body.innerText;
    const busy = /\bloading\b/i.test(text) || globalThis.dataAppPage.shownLoaders().length > 0;
    return `${busy}|${text.length}|${document.querySelectorAll("*").length}`;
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
  await context.addInitScript(pageScript());
  const page = await context.newPage();
  const response = await page.goto(url, { waitUntil: "load", timeout: NAVIGATION_TIMEOUT_MS });
  if (response !== null && !response.ok()) {
    throw new Error(`it answered HTTP ${response.status()}`);
  }
  await settle(page);
  // Read before the screenshot: a full-page shot resizes the page, and charts lay out again.
  const facts = await page.evaluate(collectFacts, { view });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const clip = { x: 0, y: 0, width: VIEWS[view].width, height: Math.min(height, MAX_SHOT_HEIGHT) };
  await page.screenshot({ path: join(OUT_DIR, `${view}.png`), fullPage: true, clip });
  await context.close();
  return facts;
}

function cannotRun(message: string): void {
  process.stderr.write(`check:render: ${message}\n`);
  process.exitCode = EXIT_CANNOT_RUN;
}

function readDevUrl(): string | null {
  return existsSync(DEV_URL_FILE) ? readFileSync(DEV_URL_FILE, "utf8").trim() : null;
}

async function main(): Promise<void> {
  const url = process.argv[2] ?? readDevUrl();
  if (url === null) {
    cannotRun(
      `no preview to open: start \`npm run dev\` in this app, which writes its URL to ${DEV_URL_FILE}, or pass the preview's URL: \`npm run check:render -- <url>\`.`,
    );
    return;
  }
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
    const brief = existsSync(BRIEF_FILE) ? readFileSync(BRIEF_FILE, "utf8") : null;
    const findings = checkRender(views, {
      brand: brandPairs(tokens),
      playbook: briefPlaybook(brief),
    });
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
