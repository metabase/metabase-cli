import { afterEach, describe, expect, it, vi } from "vitest";

import {
  PAGE_HELPERS,
  collectFacts,
  pageScript,
} from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import type { CollectArgs } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";

// The names `pageScript` sets on the global, removed after each test.
const HELPER_NAMES = ["__name", ...PAGE_HELPERS.map((helper) => helper.name)];

// Runs the collector as Playwright does: from its source, with only what `pageScript` installed,
// so a helper the page never receives fails here as it would there.
function runInPage(args: CollectArgs): unknown {
  new Function(pageScript())();
  return new Function("args", `return (${String(collectFacts)})(args);`)(args);
}

// jsdom lays nothing out: an element's box comes from its `data-box="width height"`, every
// element shows, and its rendered text is its text content.
function layOut(): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function box(this: Element) {
      const [width, height] = (this.getAttribute("data-box") ?? "0 0").split(" ").map(Number);
      return DOMRect.fromRect({ width, height });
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
  it("runs from its source with only the helpers the page script installs", () => {
    const items = Array.from({ length: 30 }, (_, index) => `<li>Store ${index + 1}</li>`).join("");
    document.body.innerHTML = `<section aria-label="Stores"><ul>${items}</ul></section><table><tbody><tr><td>Store 1</td><td><button>Open</button></td></tr></tbody></table>`;
    const facts = runInPage({ view: "mobile", listMax: 25 });
    expect(facts).toMatchObject({
      view: "mobile",
      charts: [],
      overflowing: [],
      loading: 0,
      lists: [{ label: "Stores", rows: 30, paged: false }],
      tables: [],
      metabaseTables: [],
      buttons: [],
      regions: [],
      panels: [],
      rowLists: [],
      uiColors: [],
      clips: [],
      legends: [],
      bars: [],
      buttonFills: [],
      blankButtons: [],
      pickers: [],
      periodPickers: [],
      marks: [],
      bubbles: [],
      periodNamed: null,
      periodControl: false,
      textPairs: [],
      looseTables: [],
    });
  });

  it("reads a chart's colors from the shapes that paint", () => {
    layOut();
    document.body.innerHTML = `<div class="x_chartFrame"><svg data-box="560 244">
      <path data-box="509 0" style="fill: none; stroke: #4d4c4f; stroke-width: 1px" />
      <path data-box="66 5" style="fill: #ff5c8a; stroke: none" />
      <path data-box="66 0" style="fill: #5070dd; stroke: none" />
      <rect data-box="66 20" style="fill: #00ff00; fill-opacity: 0; stroke: none" />
    </svg></div>`;
    const facts = runInPage({ view: "desktop", listMax: 25 });
    expect(facts).toMatchObject({
      charts: [{ title: null, colors: ["#4d4c4f", "#ff5c8a"], texts: [] }],
    });
  });
  it("reads a period picker's parts by its steps: their names, heights and frames", () => {
    layOut();
    const ghost = "border: 0; background: transparent; box-shadow: none";
    const framed = "border: 1px solid #e7e7e3; background: #ffffff; box-shadow: none";
    const chevron = '<svg data-box="14 14"><path d="M8.5 3 4.5 7l4 4" /></svg>';
    document.body.innerHTML = `<header style="background: #f4f4f2; box-shadow: none">
      <div role="group" aria-label="Month" style="${ghost}">
        <button aria-label="Previous month, Mar 2026" data-box="36 36" style="${ghost}">${chevron}</button>
        <button aria-haspopup="dialog" data-box="132 36" style="${framed}">Apr 2026</button>
        <button aria-label="Next month, May 2026" data-box="36 32" style="${ghost}">${chevron}</button>
      </div>
      <nav style="${ghost}"><button aria-label="Next page" data-box="32 32" style="${framed}">${chevron}</button></nav>
    </header>`;
    const facts = runInPage({ view: "desktop", listMax: 25 });
    expect(facts).toMatchObject({
      periodPickers: [
        {
          label: "Apr 2026",
          framed: false,
          parts: [
            { name: "Previous month, Mar 2026", height: 36, framed: false },
            { name: "Apr 2026", height: 36, framed: true },
            { name: "Next month, May 2026", height: 32, framed: false },
          ],
        },
      ],
    });
  });
  it("counts a box around a period picker as its frame only when it holds the picker alone", () => {
    layOut();
    const ghost = "border: 0; background: transparent; box-shadow: none";
    const chevron = '<svg data-box="14 14"><path d="M8.5 3 4.5 7l4 4" /></svg>';
    const picker = `<button aria-label="Previous month" data-box="36 36" style="${ghost}">${chevron}</button>
      <button data-box="132 36" style="${ghost}">Apr 2026</button>
      <button aria-label="Next month" data-box="36 36" style="${ghost}">${chevron}</button>`;
    document.body.innerHTML = `<main style="background: #f4f4f2; box-shadow: none">
      <header style="background: #ffffff; box-shadow: none"><b data-box="80 20">Stores</b>${picker}</header>
      <div style="background: #ffffff; box-shadow: none">${picker}</div>
    </main>`;
    const facts = runInPage({ view: "desktop", listMax: 25 });
    expect(facts).toMatchObject({
      periodPickers: [
        { label: "Apr 2026", framed: false },
        { label: "Apr 2026", framed: true },
      ],
    });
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
    const facts = runInPage({ view: "desktop", listMax: 25 });
    expect(facts).toMatchObject({
      metabaseTables: [
        {
          label: "Largest claims",
          columns: 2,
          rows: 2,
          columnTexts: [
            { title: "Employee", cells: ["Ana Ruiz", "Ben Ito"] },
            { title: "Amount", cells: ["1,166,331.6", "980.25"] },
          ],
        },
      ],
    });
  });
});
