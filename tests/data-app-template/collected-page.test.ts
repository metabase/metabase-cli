import { afterEach, describe, expect, it, vi } from "vitest";

import {
  collectFacts,
  pageScript,
} from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import type {
  ViewFacts,
  ViewName,
} from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import { checkRender } from "../../packages/cli/skill-data/data-app/template/scripts/render-rules";
import { brandPairs } from "../../packages/cli/skill-data/data-app/template/scripts/render/low-contrast";
import { PAGE_HELPERS } from "../../packages/cli/skill-data/data-app/template/scripts/render/page";
import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import { deriveTokens } from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";

const HELPER_NAMES = ["__name", "dataAppPage", "dataAppFacts", ...Object.keys(PAGE_HELPERS)];
const VIEWPORT_KEYS = ["clientWidth", "scrollWidth"];

const METABASE_BRAND = brandPairs(deriveTokens(look));

const VIEWPORT = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
} as const;

// jsdom lays nothing out: an element's box comes from its `data-box="width height x"`, x 0 when left
// out, and one without it has an empty box, so it doesn't show; every element passes
// `checkVisibility`, its rendered text is its text content, and the page is exactly the view's width.
function showApp(view: ViewName, content: string): void {
  const { width, height } = VIEWPORT[view];
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function box(this: Element) {
      const [boxWidth, boxHeight, x = 0] = (this.getAttribute("data-box") ?? "0 0")
        .split(" ")
        .map(Number);
      return DOMRect.fromRect({ x, width: boxWidth, height: boxHeight });
    },
  );
  Object.defineProperty(Element.prototype, "checkVisibility", {
    configurable: true,
    value: () => true,
  });
  Object.defineProperty(HTMLElement.prototype, "innerText", {
    configurable: true,
    get(this: HTMLElement) {
      return this.textContent;
    },
  });
  // A text lays out as one line, its element's box.
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value(this: Range) {
      const el = this.startContainer.parentElement;
      return el === null ? [] : [el.getBoundingClientRect()];
    },
  });
  for (const name of VIEWPORT_KEYS) {
    Object.defineProperty(document.documentElement, name, { configurable: true, value: width });
  }
  Object.defineProperty(document.documentElement, "clientHeight", {
    configurable: true,
    value: height,
  });
  const box = `data-box="${width} ${height}"`;
  document.body.innerHTML = `<div id="root" ${box}><div data-app-root="" ${box}><style></style>${content}</div></div>`;
}

// Runs the collector as Playwright does: from its source, with only what `pageScript` installed.
function rulesFailing(view: ViewName): string[] {
  new Function(pageScript())();
  const facts: ViewFacts = new Function("args", `return (${String(collectFacts)})(args);`)({
    view,
  });
  return checkRender([facts], { brand: METABASE_BRAND, playbook: null }).map(({ rule }) => rule);
}

const SALES = '<h1 data-box="300 40">Sales</h1>';

function card(content: string): string {
  return `<section data-box="600 200">${content}</section>`;
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, "checkVisibility");
  Reflect.deleteProperty(HTMLElement.prototype, "innerText");
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  for (const name of [...VIEWPORT_KEYS, "clientHeight"]) {
    Reflect.deleteProperty(document.documentElement, name);
  }
  for (const name of HELPER_NAMES) {
    Reflect.deleteProperty(globalThis, name);
  }
  document.body.innerHTML = "";
});

describe("checkRender on a collected page", () => {
  it("passes a row value that says didn't load, and fails the phrase inside Metabase's component", () => {
    const row =
      '<table data-box="600 40"><tbody><tr><td data-box="300 20">Shipment didn\'t load on the truck</td></tr></tbody></table>';
    showApp("desktop", SALES + card(row));
    const inRow = rulesFailing("desktop");
    const metabase =
      '<div class="mb-wrapper" data-box="600 200"><p data-box="300 20">This question didn\'t load</p></div>';
    showApp("desktop", SALES + card(metabase));
    expect([inRow, rulesFailing("desktop")]).toEqual([[], ["chart-error"]]);
  });

  it("fails the kit's own error alert, as Metabase's", () => {
    const alert =
      '<div role="alert" data-box="600 200"><p data-box="300 20">This chart couldn\'t load</p></div>';
    showApp("desktop", SALES + card(alert));
    expect(rulesFailing("desktop")).toEqual(["chart-error"]);
  });

  it("passes a phone's label that its truncating parent clips, and fails the same label unclipped", () => {
    const label =
      '<span data-box="520 20">Northwind Traders, Seattle flagship store, second floor annex</span>';
    // jsdom computes neither `overflow` from its longhands nor the longhands from `overflow`.
    const clip = "overflow: hidden; overflow-x: hidden; overflow-y: hidden; white-space: nowrap";
    showApp("mobile", `<div data-box="358 24" style="${clip}">${label}</div>`);
    const clipped = rulesFailing("mobile");
    showApp("mobile", `<div data-box="358 24">${label}</div>`);
    expect([clipped, rulesFailing("mobile")]).toEqual([[], ["overflow"]]);
  });

  it("fails a phone's row cut off past its left edge, and passes the same row inside it", () => {
    showApp("mobile", '<div data-box="300 32 -200">30 days · 3 months · 12 months</div>');
    const pastLeft = rulesFailing("mobile");
    showApp("mobile", '<div data-box="300 32 16">30 days · 3 months · 12 months</div>');
    expect([pastLeft, rulesFailing("mobile")]).toEqual([["overflow"], []]);
  });

  it("fails a clipping card that itself runs past a phone's edge", () => {
    const clip = "overflow: hidden; overflow-x: hidden; overflow-y: hidden";
    showApp(
      "mobile",
      `<div data-box="600 24" style="${clip}"><span data-box="580 20">Wide</span></div>`,
    );
    expect(rulesFailing("mobile")).toEqual(["overflow"]);
  });

  it("fails a phone's card cut off in a pane that scrolls down, and passes a wide table in a pane of its own", () => {
    // jsdom computes neither `overflow-x` from `overflow-y` nor a scroll height.
    const scrolls = "overflow-x: auto; overflow-y: auto";
    const wideCard =
      '<section data-box="600 200"><h2 data-box="120 20">Revenue by store</h2></section>';
    showApp("mobile", `<main id="pane" data-box="390 844" style="${scrolls}">${wideCard}</main>`);
    const pane = document.getElementById("pane");
    if (pane === null) {
      throw new Error("the pane didn't render");
    }
    Object.defineProperty(pane, "scrollHeight", { value: 1600 });
    Object.defineProperty(pane, "clientHeight", { value: 844 });
    const inPane = rulesFailing("mobile");
    const table =
      '<table data-box="600 120"><tbody><tr><td data-box="600 20">Ana Ruiz</td></tr></tbody></table>';
    showApp("mobile", `<div data-box="358 120" style="${scrolls}">${table}</div>`);
    expect([inPane, rulesFailing("mobile")]).toEqual([["overflow"], []]);
  });

  it("fails a phone's content cut off in a fixed shell, and passes a fixed drawer parked past the edge", () => {
    const content =
      '<section data-box="600 200"><h2 data-box="120 20">Revenue by store</h2></section>';
    showApp("mobile", `<div data-box="390 844" style="position: fixed">${content}</div>`);
    const inShell = rulesFailing("mobile");
    showApp(
      "mobile",
      `${SALES}<nav data-box="320 844 390" style="position: fixed"><a data-box="200 20 410">Orders</a></nav>`,
    );
    expect([inShell, rulesFailing("mobile")]).toEqual([["overflow"], []]);
  });

  it("holds 18.66px regular and semibold text to text's floor, and bold text to large text's", () => {
    const failsAt = (weight: number) => {
      showApp(
        "desktop",
        `${SALES}<h2 data-box="400 26" style="color: #8a8784; background-color: #ffffff; font-size: 18.66px; font-weight: ${weight}">How the chain did</h2>`,
      );
      return rulesFailing("desktop");
    };
    expect([400, 600, 700].map(failsAt)).toEqual([["low-contrast"], ["low-contrast"], []]);
  });

  it("judges text the app shows beside its root, as text inside it", () => {
    const toast =
      '<div role="status" data-box="120 32" style="color: #cccccc; background-color: #ffffff">Saved</div>';
    showApp("desktop", SALES);
    document.body.insertAdjacentHTML("beforeend", toast);
    const beside = rulesFailing("desktop");
    showApp("desktop", SALES + toast);
    expect([beside, rulesFailing("desktop")]).toEqual([["low-contrast"], ["low-contrast"]]);
  });

  it("leaves out the preview's diagnostics toggle beside the root", () => {
    showApp("desktop", SALES);
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div><div><button type="button" title="Data app diagnostics" data-box="96 28" style="color: #ffffff; background-color: #509ee3">Diagnostics</button></div></div>',
    );
    expect(rulesFailing("desktop")).toEqual([]);
  });

  it("passes text drawn transparent to hold its width, and fails the same text drawn pale", () => {
    const figure = (color: string) =>
      `${SALES}<p data-box="200 20" style="color: ${color}; background-color: #ffffff">$000,000</p>`;
    showApp("desktop", figure("transparent"));
    const transparent = rulesFailing("desktop");
    showApp("desktop", figure("#cccccc"));
    expect([transparent, rulesFailing("desktop")]).toEqual([[], ["low-contrast"]]);
  });

  it("fails a region still on its loading text, as one on the template's skeleton, and passes copy that names a loading dock", () => {
    showApp("desktop", SALES + card('<div data-slot="skeleton" data-box="600 200"></div>'));
    const onSkeleton = rulesFailing("desktop");
    showApp("desktop", SALES + card('<p data-box="100 20">Loading…</p>'));
    const onText = rulesFailing("desktop");
    showApp("desktop", SALES + card('<p data-box="200 20">Loading dock 4</p>'));
    expect([onSkeleton, onText, rulesFailing("desktop")]).toEqual([["stuck"], ["stuck"], []]);
  });

  it("passes a loaded card whose class only mentions a skeleton, and fails one whose class names one", () => {
    const loaded = (className: string) =>
      `${SALES}<section class="${className}" data-box="600 200"><p data-box="200 20">Revenue $12,400</p></section>`;
    const failing = (className: string) => {
      showApp("desktop", loaded(className));
      return rulesFailing("desktop");
    };
    expect(
      ["no-skeleton-gap", "skeleton", "kpi-skeleton", "_figureSkeleton_1v2rq_67"].map(failing),
    ).toEqual([[], ["stuck"], ["stuck"], ["stuck"]]);
  });

  it("fails a region still on a spinning icon", () => {
    const spinner =
      '<svg class="lucide lucide-loader-circle animate-spin" data-box="24 24" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>';
    showApp("desktop", SALES + card(spinner));
    expect(rulesFailing("desktop")).toEqual(["stuck"]);
  });
});
