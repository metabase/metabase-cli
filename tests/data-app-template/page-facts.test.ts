import { afterEach, describe, expect, it, vi } from "vitest";

import {
  collectFacts,
  pageScript,
} from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import type {
  CollectArgs,
  ViewFacts,
} from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import { PAGE_HELPERS } from "../../packages/cli/skill-data/data-app/template/scripts/render/page";

const HELPER_NAMES = ["__name", "dataAppPage", "dataAppFacts", ...Object.keys(PAGE_HELPERS)];

// Runs the collector as Playwright does: from its source, with only what `pageScript` installed,
// so a helper the page never receives fails here as it would there.
function runInPage(args: CollectArgs): ViewFacts {
  new Function(pageScript())();
  return new Function("args", `return (${String(collectFacts)})(args);`)(args);
}

// jsdom lays nothing out: an element's box comes from its `data-box="width height x y"`, and one
// without it has an empty box, so it doesn't show; every element passes `checkVisibility`, and its
// rendered text is its text content.
function layOut(): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function box(this: Element) {
      const [width, height, x, y] = (this.getAttribute("data-box") ?? "0 0").split(" ").map(Number);
      return DOMRect.fromRect({ x, y, width, height });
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
}

// The template's `AppRoot`: its fonts' `<style>`, then whatever the app drew.
function appRoot(content: string): string {
  return `<div data-app-root="" data-box="1440 900"><style></style>${content}</div>`;
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, "checkVisibility");
  Reflect.deleteProperty(HTMLElement.prototype, "innerText");
  for (const name of HELPER_NAMES) {
    Reflect.deleteProperty(globalThis, name);
  }
  document.body.innerHTML = "";
});

describe("collectFacts", () => {
  it("reads the template's skeleton and a progress bar with no value as loading, by their regions, not one with a value", () => {
    layOut();
    document.body.innerHTML = [
      '<section aria-label="Revenue by month" data-box="600 200"><div data-slot="skeleton" data-box="200 20"></div></section>',
      '<section aria-label="Orders" data-box="600 200"><div role="progressbar" data-box="200 4"></div>',
      '<div role="progressbar" aria-valuenow="40" data-box="200 4"></div></section>',
    ].join("");
    expect(runInPage({ view: "desktop" }).loading).toEqual(["Revenue by month", "Orders"]);
  });

  it("reads a text's label whole, so a check:render line cuts it once, with an ellipsis", () => {
    layOut();
    const label = "Orders by month, for every store in the northern region and its annex";
    document.body.innerHTML = `<div id="root" data-box="1440 900"><p data-box="600 20" style="color: #cccccc">${label}</p></div>`;
    expect(runInPage({ view: "desktop" }).textPairs).toEqual([
      { label, color: "#cccccc", background: "#ffffff", large: false },
    ]);
  });

  it("reads an app root holding only its style as not shown, and one with a shown title as shown", () => {
    layOut();
    document.body.innerHTML = `${appRoot("")}<span data-box="80 20">Diagnostics</span>`;
    const blankPage = runInPage({ view: "desktop" });
    document.body.innerHTML = appRoot('<h1 data-box="300 40">Sales</h1>');
    expect([blankPage.appShown, runInPage({ view: "desktop" }).appShown]).toEqual([false, true]);
  });

  it("reads a chart's bars from the shapes that fill", () => {
    layOut();
    document.body.innerHTML = `<div class="x_chartFrame"><svg data-box="560 244">
      <path data-box="509 0" style="fill: none; stroke: #4d4c4f; stroke-width: 1px" />
      <path data-box="66 5" style="fill: #ff5c8a; stroke: none" />
      <path data-box="66 0" style="fill: #5070dd; stroke: none" />
      <rect data-box="66 20" style="fill: #00ff00; fill-opacity: 0; stroke: none" />
    </svg></div>`;
    expect(runInPage({ view: "desktop" }).charts).toEqual([
      {
        title: null,
        marks: [{ fill: "#ff5c8a", x: 0, y: 0, width: 66, height: 5 }],
      },
    ]);
  });

  it("reads each Metabase table column's title over its first cells", () => {
    layOut();
    document.body.innerHTML = `<section><h2>Largest claims</h2><div data-testid="table-root" data-box="600 200">
      <div data-testid="table-header">
        <div role="columnheader" data-header-id="employee" data-box="200 36"><div data-testid="header-cell" data-box="200 36">Employee</div></div>
        <div role="columnheader" data-header-id="amount" data-box="200 36"><div data-testid="header-cell" data-box="200 36">Amount</div></div>
      </div>
      <div data-testid="table-body">
        <div role="row"><div role="gridcell" data-column-id="employee">Ana Ruiz</div><div role="gridcell" data-column-id="amount">1,166,331.6</div></div>
        <div role="row"><div role="gridcell" data-column-id="employee">Ben Ito</div><div role="gridcell" data-column-id="amount">980.25</div></div>
      </div>
    </div></section>`;
    expect(runInPage({ view: "desktop" }).metabaseTables).toEqual([
      {
        label: "Largest claims",
        columnTexts: [
          { title: "Employee", cells: ["Ana Ruiz", "Ben Ito"] },
          { title: "Amount", cells: ["1,166,331.6", "980.25"] },
        ],
      },
    ]);
  });
});

// A card of headline figures, each a label over its number over its note, every block at the
// box `place` gives it, as `headline-figures.tsx` draws them inside a shadcn `Card`.
function figureCard(count: number, place: (index: number) => string): string {
  const blocks = Array.from(
    { length: count },
    (_, index) =>
      `<div data-box="${place(index)}"><span>Orders</span><data style="font-size: 28px" data-box="120 30">1,${index}40</data><span>+12 vs the range before</span></div>`,
  ).join("");
  return `<div id="root"><section aria-label="What promotions drove and cost"><div data-slot="card" data-box="1200 420">${blocks}</div></section></div>`;
}

describe("collectFacts' figure rows", () => {
  it("reads five figures a card stacks in one narrow column, and the same five laid across", () => {
    layOut();
    document.body.innerHTML = figureCard(5, (index) => `150 80 525 ${index * 84}`);
    const stacked = runInPage({ view: "desktop" });
    document.body.innerHTML = figureCard(5, (index) => `220 80 ${index * 236} 0`);
    const across = runInPage({ view: "desktop" });
    expect([stacked, across]).toMatchObject([
      {
        figureRows: [
          {
            label: "What promotions drove and cost",
            figures: 5,
            stacked: true,
            widest: 150,
            width: 1200,
          },
        ],
      },
      {
        figureRows: [
          {
            label: "What promotions drove and cost",
            figures: 5,
            stacked: false,
            widest: 220,
            width: 1200,
          },
        ],
      },
    ]);
  });

  it("finds no row in a card of one figure", () => {
    layOut();
    document.body.innerHTML = figureCard(1, () => "150 80 0 0");
    expect(runInPage({ view: "desktop" })).toMatchObject({ figureRows: [] });
  });
});
