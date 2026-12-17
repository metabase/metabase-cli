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
  // jsdom's layout viewport is 0 wide: it takes the window's width.
  Object.defineProperty(document.documentElement, "clientWidth", {
    configurable: true,
    value: window.innerWidth,
  });
  // A text lays out as one line, its element's box.
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value(this: Range) {
      const el = this.startContainer.parentElement;
      return el === null ? [] : [el.getBoundingClientRect()];
    },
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
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  Reflect.deleteProperty(document.documentElement, "clientWidth");
  for (const name of HELPER_NAMES) {
    Reflect.deleteProperty(globalThis, name);
  }
  document.body.innerHTML = "";
});

// A store's card in a wall, and a choice's chip drawn as a rounded box.
function storeCard(name: string): string {
  return `<div data-slot="card" data-box="280 120"><h3 data-box="200 20">${name}</h3><p data-box="200 20">12 orders</p></div>`;
}

function choiceChip(name: string): string {
  return `<label data-box="120 32" style="border-top-left-radius: 6px; border-top: 1px solid #cccccc; border-right: 1px solid #cccccc; border-bottom: 1px solid #cccccc; border-left: 1px solid #cccccc"><input type="radio" name="supplier" />${name}</label>`;
}

// A record card's row of three pills, each drawn as a rounded box on a ground of its own.
function pillRow(attributes: string, display: string): string {
  return `<div>${["Paid", "Shipped", "Gift"]
    .map(
      (name) =>
        `<span ${attributes} style="display: ${display}; border-top-left-radius: 9999px; background-color: #e0f0ff">${name}</span>`,
    )
    .join("")}</div>`;
}

// Three stores' cards of one width under a heading.
function wall(name: string, width: number): string {
  return `<div>${["Leeds", "York", "Hull"].map((store) => `<div data-slot="card" data-box="${width} 120"><h3 data-box="100 20">${store}</h3></div>`).join("")}</div>`.replace(
    "<div>",
    `<div><h2>${name}</h2>`,
  );
}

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

  it("reads a wall of cards inside a wide card as boxed, and a choice's chips as no wall", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="900 400"><h2>Franchises</h2><div>${["Leeds", "York", "Hull"].map(storeCard).join("")}</div></div>
      <div data-slot="card" data-box="900 200"><h2>Supplier</h2><div>${["North", "South", "West"].map(choiceChip).join("")}</div></div>
    </div>`;
    const facts = runInPage({ view: "desktop" });
    expect(facts).toMatchObject({
      cardWalls: [{ label: "Franchises", cards: 3, boxed: true }],
    });
  });

  it("reads no wall from a record card's badges, inline pills or short chips", () => {
    layOut();
    document.body.innerHTML = `<div id="root"><div data-slot="card" data-box="900 300"><h2>Order 1042</h2>
      ${pillRow('data-slot="badge" data-box="72 40"', "flex")}
      ${pillRow('data-box="72 40"', "inline-flex")}
      ${pillRow('data-box="72 22"', "flex")}
    </div></div>`;
    expect(runInPage({ view: "desktop" })).toMatchObject({ cardWalls: [] });
  });

  it("reads a wall of cards each inside a link or a list item, or set apart by a status class or a badge", () => {
    layOut();
    const bordered =
      "border-top-left-radius: 8px; border-top: 1px solid #cccccc; border-right: 1px solid #cccccc; border-bottom: 1px solid #cccccc; border-left: 1px solid #cccccc";
    const linked = ["Leeds", "York", "Hull"]
      .map(
        (name) =>
          `<a href="/stores/${name}"><div data-box="300 120" style="${bordered}"><h3 data-box="200 20">${name}</h3><p data-box="200 20">12 orders</p></div></a>`,
      )
      .join("");
    const listed = ["Leeds", "York", "Hull"].map((name) => `<li>${storeCard(name)}</li>`).join("");
    const statuses = [
      `<div data-slot="card" class="store ok" data-box="300 120"><h3 data-box="200 20">Leeds</h3><p data-box="200 20">12 orders</p></div>`,
      `<div data-slot="card" class="store late" data-box="300 120"><h3 data-box="200 20">York</h3><p data-box="200 20">9 orders</p></div>`,
      `<div data-slot="card" class="store ok" data-box="300 140"><h3 data-box="200 20">Hull</h3><p data-box="200 20">4 orders</p><span data-box="200 20">Late</span></div>`,
    ].join("");
    document.body.innerHTML = `<div id="root">
      <section aria-label="Stores by link"><div>${linked}</div></section>
      <section aria-label="Stores by list item"><ul>${listed}</ul></section>
      <section aria-label="Stores by status"><div>${statuses}</div></section>
    </div>`;
    expect(runInPage({ view: "desktop" })).toMatchObject({
      cardWalls: [
        { label: "Stores by link", cards: 3, pieces: 2, boxed: false },
        { label: "Stores by list item", cards: 3, pieces: 2, boxed: false },
        { label: "Stores by status", cards: 3, pieces: 3, boxed: false },
      ],
    });
  });

  it("measures a wall's cards against the layout viewport, which a phone zoomed out to fit a wide page keeps", () => {
    layOut();
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1200);
    Object.defineProperty(document.documentElement, "clientWidth", {
      configurable: true,
      value: 390,
    });
    document.body.innerHTML = `<div id="root">${wall("Narrow", 120)}${wall("Wide", 300)}</div>`;
    expect(runInPage({ view: "mobile" })).toMatchObject({
      cardWalls: [{ label: "Narrow", cards: 3 }],
    });
  });

  it("leaves a card's list, numbered list or term list out of its pieces of text, as its tables", () => {
    layOut();
    const entries = ["Leeds", "York", "Hull", "Bath", "Ely"];
    const lists = [
      `<ul>${entries.map((name) => `<li><span data-box="200 20">${name}</span><span data-box="200 20">$1,200</span></li>`).join("")}</ul>`,
      `<ol>${entries.map((name) => `<li><span data-box="200 20">${name}</span><span data-box="200 20">$1,200</span></li>`).join("")}</ol>`,
      `<dl>${entries.map((name) => `<dt data-box="200 20">${name}</dt><dd data-box="200 20">$1,200</dd>`).join("")}</dl>`,
    ];
    const panels = lists
      .map(
        (list) =>
          `<div data-slot="card" data-box="300 260"><h3 data-box="200 20">Top 5 stores</h3>${list}</div>`,
      )
      .join("");
    document.body.innerHTML = `<div id="root"><section aria-label="Top stores"><div>${panels}</div></section></div>`;
    expect(runInPage({ view: "desktop" })).toMatchObject({
      cardWalls: [{ label: "Top stores", cards: 3, pieces: 1, boxed: false }],
    });
  });

  it("reads no rows from a picker's help steps and no figures from its buttons, labels, radios and tabs", () => {
    layOut();
    document.body.innerHTML = `<div id="root" data-box="1000 400">
      <label data-box="200 20">Top 10 stores</label>
      <select data-box="200 32"><option>Leeds</option></select>
      <button data-box="80 32">7 days</button>
      <div role="radio" data-box="80 32">30 days</div>
      <div role="tab" data-box="80 32">2026</div>
      <ol data-box="400 80"><li data-box="400 20">Pick a store</li><li data-box="400 20">Pick a range</li><li data-box="400 20">Read its orders</li></ol>
    </div>`;
    expect(runInPage({ view: "desktop" })).toMatchObject({
      firstScreen: { controls: 1, charts: 0, rows: 0, figures: 0 },
    });
  });

  it("counts the app's own controls that pick a date or a period, not other buttons or Metabase's", () => {
    layOut();
    document.body.innerHTML = [
      '<div role="radio" data-box="80 32">12 months</div>',
      '<button data-box="80 32">All time</button>',
      '<input type="date" data-box="120 32" />',
      '<button aria-label="Pick the target day" data-box="32 32"></button>',
      '<button data-box="80 32">Export</button>',
      '<div class="mb-wrapper"><button data-box="80 32">Previous 30 days</button></div>',
    ].join("");
    expect(runInPage({ view: "desktop" }).periodControls).toBe(4);
  });

  it("reads a chart's colors and bars from the shapes that paint", () => {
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
        texts: [],
        marks: [{ fill: "#ff5c8a", x: 0, y: 0, width: 66, height: 5 }],
      },
    ]);
  });

  it("reads each Metabase number's height beside its chart frame's", () => {
    layOut();
    document.body.innerHTML = `<section aria-label="Net revenue"><div class="x_chartFrame" data-box="300 240">
      <div data-testid="scalar-root" data-box="300 240">
        <div data-testid="scalar-content" data-box="120 48"><h3 data-testid="scalar-value">$12,400</h3></div>
      </div>
    </div></section>`;
    expect(runInPage({ view: "desktop" })).toMatchObject({
      figures: [{ label: "Net revenue", box: 240, content: 48 }],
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

describe("collectFacts' card space", () => {
  it("reads each card's empty bottom, emptiest band, text nearest its edge and reach, and the gap beside it", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="600 400 0 0"><h3 data-box="100 20 20 20">Last flagged</h3><p data-box="200 20 20 112">Slow prep</p></div>
      <div data-slot="card" data-box="600 100 616 0"><h3 data-box="160 20 617 10">Waiting for a decision</h3></div>
    </div>`;
    expect(runInPage({ view: "desktop" })).toMatchObject({
      cardSpace: [
        {
          label: "Last flagged",
          width: 600,
          height: 400,
          charted: false,
          table: false,
          emptyBottom: 268,
          innerGap: 72,
          edge: 20,
          innerWidth: 600,
          emptiest: 380,
        },
        {
          label: "Waiting for a decision",
          emptyBottom: 70,
          innerGap: 0,
          edge: 1,
          emptiest: 439,
        },
      ],
      gutters: [{ between: "Last flagged and Waiting for a decision", across: true, gap: 16 }],
    });
  });

  it("reads the gap down one column, and none past a title or below a shorter column", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="600 100 0 0"><h3 data-box="100 20 20 20">Queue</h3></div>
      <div data-slot="card" data-box="600 100 0 148"><h3 data-box="100 20 20 168">Past flags</h3></div>
      <h2 data-box="200 24 0 260">History</h2>
      <div data-slot="card" data-box="600 100 0 296"><h3 data-box="100 20 20 316">Visits</h3></div>
      <div data-slot="card" data-box="1216 100 0 700"><h3 data-box="100 20 20 720">Orders</h3></div>
    </div>`;
    expect(runInPage({ view: "desktop" })).toMatchObject({
      gutters: [{ between: "Queue over Past flags", across: false, gap: 48 }],
    });
  });
});
