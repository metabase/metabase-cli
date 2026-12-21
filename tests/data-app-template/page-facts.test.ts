import { afterEach, describe, expect, it, vi } from "vitest";

import {
  collectFacts,
  pageScript,
} from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import type {
  CollectArgs,
  ViewFacts,
} from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import { checkRender } from "../../packages/cli/skill-data/data-app/template/scripts/render-rules";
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

// jsdom draws an svg's text as a plain `SVGElement` with no transform: each text takes
// `SVGGraphicsElement`'s prototype and the matrix Chromium's `getCTM` gives its `data-turn` degrees.
function turnTexts(): void {
  for (const text of document.querySelectorAll("text")) {
    const radians = (Number(text.getAttribute("data-turn") ?? "0") * Math.PI) / 180;
    Object.setPrototypeOf(text, SVGGraphicsElement.prototype);
    Object.defineProperty(text, "getCTM", {
      value: () => ({ a: Math.cos(radians), b: Math.sin(radians) }),
    });
  }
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

type RuleName = ReturnType<typeof checkRender>[number]["rule"];

// What one rule says of the page's desktop facts.
function messagesOf(rule: RuleName): string[] {
  return checkRender([runInPage({ view: "desktop" })], { brand: [], playbook: null })
    .filter((finding) => finding.rule === rule)
    .map((finding) => finding.message);
}

// The columns of a three-column grid of cards 16px apart in a 1216px column, as Chromium sets them.
const THIRDS = [
  { x: 112, width: 394.66 },
  { x: 522.66, width: 394.67 },
  { x: 933.33, width: 394.66 },
];

// A card of such a grid holding a title, a figure and a comparison.
function figureCard(title: string, titleWidth: number, column: number, y: number): string {
  const { x, width } = THIRDS[column];
  return `<div data-slot="card" data-box="${width} 116.84 ${x} ${y}">
    <h3 data-box="${titleWidth} 18 ${x + 20} ${y + 19}">${title}</h3>
    <p data-box="107 33 ${x + 20} ${y + 47}">$12.4k</p>
    <p data-box="101 16 ${x + 20} ${y + 82}">+4% vs March</p>
  </div>`;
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

  it("reads a picker's select, button and radio as its controls, and none of its text as rows or figures", () => {
    layOut();
    document.body.innerHTML = `<div id="root" data-box="1000 400">
      <label data-box="200 20">Top 10 stores</label>
      <select data-box="200 32"><option>Leeds</option></select>
      <button data-box="80 32">7 days</button>
      <div role="radio" data-box="80 32">30 days</div>
      <div role="tab" data-box="80 32">2026</div>
      <ol data-box="400 80"><li data-box="400 20">Pick a store</li><li data-box="400 20">Pick a range</li><li data-box="400 20">Read its orders</li></ol>
    </div>`;
    expect(runInPage({ view: "desktop" }).firstScreen).toEqual({
      controls: 3,
      charts: 0,
      rows: 0,
      figures: 0,
      pickers: 1,
      blankPickers: 0,
    });
  });

  it("counts a figure leading its line as one, not a number inside a heading, a label or a sentence", () => {
    layOut();
    document.body.innerHTML = `<div id="root" data-box="1440 900">
      <h1 data-box="400 40">Stock moves in 2026</h1>
      <p data-box="400 20">Pick 2 stores to move stock between.</p>
      <select data-box="200 32"><option></option></select>
      <p data-box="100 33">$12.4k</p>
      <p data-box="100 33">8,214</p>
      <p data-box="100 33">−5.6%</p>
      <p data-box="100 33">493.95 kg</p>
      <p data-box="100 20">25.14 kg under threshold</p>
      <p data-box="100 20">Reorder threshold 59.14 kg</p>
      <p data-box="100 20">12 stores have stock to spare this week</p>
    </div>`;
    expect(runInPage({ view: "desktop" }).firstScreen).toEqual({
      controls: 1,
      charts: 0,
      rows: 0,
      figures: 5,
      pickers: 1,
      blankPickers: 1,
    });
  });

  it("reads a radio-chip picker and a group of pressed buttons as controls on a first screen with no data", () => {
    layOut();
    document.body.innerHTML = `<div id="root" data-box="1440 900">
      <p data-box="400 20">Pick a store to see its orders.</p>
      <div role="radiogroup" data-box="600 40">
        <button role="radio" aria-checked="false" data-box="100 32">Leeds</button>
        <button role="radio" aria-checked="false" data-box="100 32">Denver</button>
      </div>
      <div role="group" data-box="600 40">
        <button aria-pressed="false" data-box="100 32">Leeds</button>
        <button aria-pressed="false" data-box="100 32">Denver</button>
      </div>
    </div>`;
    expect(runInPage({ view: "desktop" }).firstScreen).toEqual({
      controls: 4,
      charts: 0,
      rows: 0,
      figures: 0,
      pickers: 2,
      blankPickers: 2,
    });
  });

  it("reads no control from action buttons", () => {
    layOut();
    document.body.innerHTML = `<div id="root" data-box="1440 900">
      <button data-box="120 32">New request</button>
      <button data-box="120 32">Export</button>
    </div>`;
    expect(runInPage({ view: "desktop" }).firstScreen).toEqual({
      controls: 0,
      charts: 0,
      rows: 0,
      figures: 0,
      pickers: 0,
      blankPickers: 0,
    });
  });

  it("reads a picker as blank on its empty option, an empty combobox input or its placeholder, or chips none of which is picked", () => {
    layOut();
    document.body.innerHTML = `<div id="root" data-box="1000 400">
      <select data-box="200 32"><option value="">Pick a store</option><option value="1">Leeds</option></select>
      <select data-box="200 32"><option value="1">Leeds</option></select>
      <input role="combobox" placeholder="Search stores" data-box="200 32" />
      <button role="combobox" data-box="200 32"><span data-placeholder="">Pick an item</span></button>
      <button role="combobox" data-box="200 32"><span>Flour</span></button>
      <div role="radiogroup" data-box="200 32"><button role="radio" aria-checked="false" data-box="80 32">Leeds</button></div>
      <div role="group" data-box="200 32"><button aria-pressed="false" data-box="80 32">Denver</button></div>
      <div role="group" data-box="200 32"><button aria-pressed="true" data-box="80 32">Hull</button></div>
    </div>`;
    expect(runInPage({ view: "desktop" }).firstScreen).toEqual({
      controls: 8,
      charts: 0,
      rows: 0,
      figures: 0,
      pickers: 8,
      blankPickers: 5,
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

  it("reads a chart's turned labels, not its y axis's title, which ECharts turns a quarter and centres", () => {
    layOut();
    document.body.innerHTML = `<div class="x_chartFrame"><svg data-box="358 244">
      <text data-turn="-90" text-anchor="middle">Revenue</text>
      <text data-turn="-45" text-anchor="end">Taipei Garden Boba Flagship</text>
      <text data-turn="-45" text-anchor="end">Chiang Mai Old City Boba Bar</text>
      <text data-turn="-90" text-anchor="end">Austin</text>
      <text text-anchor="middle">Orders</text>
    </svg></div>`;
    turnTexts();
    expect(runInPage({ view: "desktop" }).charts).toEqual([
      {
        title: null,
        texts: [
          "Revenue",
          "Taipei Garden Boba Flagship",
          "Chiang Mai Old City Boba Bar",
          "Austin",
          "Orders",
        ],
        turned: ["Taipei Garden Boba Flagship", "Chiang Mai Old City Boba Bar", "Austin"],
        marks: [],
      },
    ]);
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
        texts: [],
        turned: [],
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

// A card's title over two rows, each with a rule above it, from `y` down.
function queueRows(y: number): string {
  return `<h3 data-box="100 20 20 ${y + 20}">Queue</h3>
        <div style="border-top: 1px solid rgb(220, 223, 224)" data-box="1160 40 20 ${y + 60}"><p data-box="100 20 20 ${y + 70}">Oat milk</p></div>
        <div style="border-top: 1px solid rgb(220, 223, 224)" data-box="1160 40 20 ${y + 100}"><p data-box="80 20 20 ${y + 110}">Tapioca</p></div>`;
}

describe("collectFacts' card space", () => {
  it("reads a card's chart from its own helpers, whatever globals of the same names the page sets", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="600 100 0 0"><h3 data-box="100 20 20 20">Queue</h3><svg data-box="16 16 560 22"></svg></div>
    </div>`;
    new Function(pageScript())();
    Reflect.set(globalThis, "inFrame", () => false);
    Reflect.set(globalThis, "isBigSvg", () => true);
    const facts: ViewFacts = new Function("args", `return (${String(collectFacts)})(args);`)({
      view: "desktop",
    });
    expect(facts.cardSpace.map(({ charted }) => charted)).toEqual([false]);
  });

  it("reads each card's text nearest its edge, its emptiest strip, and the gap beside it", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="600 400 0 0"><h3 data-box="100 20 20 20">Last flagged</h3><p data-box="200 20 20 112">Slow prep</p></div>
      <div data-slot="card" data-box="600 100 616 0"><h3 data-box="160 20 617 10">Waiting for a decision</h3></div>
    </div>`;
    const { cardSpace, gutters } = runInPage({ view: "desktop" });
    expect({ cardSpace, gutters }).toEqual({
      cardSpace: [
        {
          label: "Last flagged",
          width: 600,
          charted: false,
          table: false,
          edge: { text: "Last flagged", distance: 20 },
          innerWidth: 600,
          emptiest: 380,
          underHead: true,
          errorText: "",
        },
        {
          label: "Waiting for a decision",
          width: 600,
          charted: false,
          table: false,
          edge: { text: "Waiting for a decision", distance: 1 },
          innerWidth: 600,
          emptiest: 439,
          underHead: false,
          errorText: "",
        },
      ],
      gutters: [
        {
          first: "Last flagged",
          second: "Waiting for a decision",
          across: true,
          charted: false,
          gap: 16,
        },
      ],
    });
  });

  it("reads the gap to each card's nearest neighbour, none past a title and none under a shorter column", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="600 100 0 0"><h3 data-box="100 20 20 20">Queue</h3></div>
      <div data-slot="card" data-box="600 100 0 148"><h3 data-box="100 20 20 168">Past flags</h3></div>
      <h2 data-box="200 24 0 260">History</h2>
      <div data-slot="card" data-box="600 100 0 296"><h3 data-box="100 20 20 316">Visits</h3></div>
      <div data-slot="card" data-box="600 650 616 0"><h3 data-box="100 20 636 20">Waiting</h3></div>
      <div data-slot="card" data-box="1216 100 0 700"><h3 data-box="100 20 20 720">Orders</h3></div>
    </div>`;
    expect(runInPage({ view: "desktop" }).gutters).toEqual([
      { first: "Queue", second: "Past flags", across: false, charted: false, gap: 48 },
      { first: "Queue", second: "Waiting", across: true, charted: false, gap: 16 },
      { first: "Past flags", second: "Waiting", across: true, charted: false, gap: 16 },
      { first: "Visits", second: "Waiting", across: true, charted: false, gap: 16 },
      { first: "Waiting", second: "Orders", across: false, charted: false, gap: 50 },
    ]);
  });

  it("reads the gap beside a card to its nearest neighbour, not to a card further off at another height", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="300 100 0 0"><h3 data-box="100 20 20 20">Queue</h3></div>
      <div data-slot="card" data-box="300 150 316 150"><h3 data-box="100 20 336 170">Waiting</h3></div>
      <div data-slot="card" data-box="300 300 632 0"><h3 data-box="100 20 652 20">Done</h3></div>
    </div>`;
    expect(
      runInPage({ view: "desktop" }).gutters.map(({ first, second }) => [first, second]),
    ).toEqual([["Waiting", "Done"]]);
  });

  it("reads a card holding a chart or a Metabase component as charted", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="600 300 0 0"><h3 data-box="100 20 20 20">Orders</h3><svg data-box="560 240 20 50"></svg></div>
      <div data-slot="card" data-box="600 300 616 0"><h3 data-box="100 20 636 20">Revenue</h3><div data-metabase="" data-box="560 240 636 50"></div></div>
      <div data-slot="card" data-box="600 300 0 316"><h3 data-box="100 20 20 336">Notes</h3><svg data-box="16 16 20 366"></svg></div>
    </div>`;
    expect(runInPage({ view: "desktop" }).cardSpace.map(({ charted }) => charted)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("reads a line in a box that clips by the part it shows, past the side the box cuts and a line it hides", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="600 260 0 0">
        <h3 data-box="100 20 20 20">Queue</h3>
        <div style="overflow-y: auto" data-box="600 200 0 60"><p data-box="200 20 30 250">Slow prep</p><p data-box="200 20 2 300">Late</p></div>
      </div>
      <div data-slot="card" data-box="600 100 616 0">
        <h3 data-box="100 20 636 20">Supplier</h3>
        <div style="overflow-x: hidden" data-box="300 20 636 60"><span data-box="900 20 636 60">Golden Tapioca Company of the Northern Districts</span></div>
      </div>
      <div data-slot="card" data-box="600 200 0 276">
        <h3 data-box="100 20 20 296">Orders</h3>
        <div style="overflow-x: auto" data-box="600 120 0 336"><table data-box="600 120 0 336"><tbody><tr><td data-box="100 20 2 346">Ana Ruiz</td></tr></tbody></table></div>
      </div>
    </div>`;
    expect(runInPage({ view: "desktop" }).cardSpace.map(({ edge }) => edge)).toEqual([
      { text: "Queue", distance: 20 },
      { text: "Supplier", distance: 20 },
      { text: "Ana Ruiz", distance: 2 },
    ]);
  });

  it("reads the text of a card's own alerts and Metabase components, not of the card's other text", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="1216 300 0 0">
        <h3 data-box="100 20 20 20">Revenue by month</h3>
        <div role="alert" data-box="300 72 458 120"><span data-box="300 20 458 130">This chart didn’t load. Reload the page to try again.</span></div>
      </div>
      <div data-slot="card" data-box="1216 100 0 316"><h3 data-box="100 20 20 336">Notes</h3><p data-box="200 20 20 370">Two orders didn’t load onto the van.</p></div>
    </div>`;
    expect(runInPage({ view: "desktop" }).cardSpace.map(({ errorText }) => errorText)).toEqual([
      "This chart didn’t load. Reload the page to try again.",
      "",
    ]);
  });

  it("passes sparse-card on a page notice that is its own card, and names its load error in chart-error", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div role="alert" style="border-top-left-radius: 8px; border-radius: 8px; background-color: rgb(244, 244, 242)" data-box="1184 60 128 176">
        <span data-box="220 20 144 196">The deliveries didn’t load.</span><button data-box="90 32 380 190">Try again</button>
      </div>
    </div>`;
    expect([messagesOf("sparse-card"), messagesOf("chart-error")]).toEqual([
      [],
      ['The page shows "didn\'t load".'],
    ]);
  });

  it("reads a rounded box bordered all round as a card, and not a badge or a link drawn the same", () => {
    layOut();
    const drawn =
      "border: 1px solid rgb(220, 223, 224); border-top-left-radius: 8px; border-radius: 8px";
    document.body.innerHTML = `<div id="root">
      <div style="${drawn}" data-box="600 100 0 0"><h3 data-box="100 20 20 20">Bordered</h3></div>
      <div data-slot="badge" style="${drawn}" data-box="600 100 0 116"><h3 data-box="100 20 20 136">Badge</h3></div>
      <a style="${drawn}; display: block" data-box="600 100 0 232"><h3 data-box="100 20 20 252">Link</h3></a>
    </div>`;
    expect(runInPage({ view: "desktop" }).cardSpace.map(({ label }) => label)).toEqual([
      "Bordered",
    ]);
  });

  it("reads a card's emptiest strip under its head, so a caption at the head's far end fills none of it", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="1200 160 0 0">
        <h3 data-box="160 20 20 20">Act on promotions</h3><p data-box="400 20 780 20">Tick promotions above first</p>
        <button data-box="130 36 20 60">Review retiring</button><button data-box="150 36 300 60">Review extending</button>
      </div>
    </div>`;
    expect(runInPage({ view: "desktop" }).cardSpace).toEqual([
      {
        label: "Act on promotions",
        width: 1200,
        charted: false,
        table: false,
        edge: { text: "Act on promotions", distance: 20 },
        innerWidth: 1200,
        emptiest: 750,
        underHead: true,
        errorText: "",
      },
    ]);
  });

  it("reads a filled box as content across its width, and not a row's rule above it", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="1200 160 0 0">${queueRows(0)}</div>
      <div data-slot="card" data-box="1200 200 0 176">${queueRows(176)}<div style="background-color: rgb(244, 244, 242)" data-box="1200 40 0 336"></div></div>
    </div>`;
    expect(runInPage({ view: "desktop" }).cardSpace.map(({ emptiest }) => emptiest)).toEqual([
      1080, 0,
    ]);
  });

  it("reads the page column's emptiest strip when it holds cards", () => {
    layOut();
    document.body.innerHTML = `<div id="root"><main data-box="1216 600 112 0">
      <h1 data-box="300 40 112 0">Fix a stock count</h1>
      <div data-slot="card" data-box="768 400 112 100"><h3 data-box="200 20 132 120">Ingredients</h3></div>
    </main></div>`;
    expect(runInPage({ view: "desktop" }).pageSpace).toEqual([{ width: 1216, emptiest: 448 }]);
  });

  it("names a template Card by its CardTitle, not by a heading in it, its text run together or a nested card's heading", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="395 142 112 176">
        <div data-slot="card-header" data-box="395 44 112 192">
          <div data-slot="card-title" data-box="96 18 128 193">Escalations</div>
          <div data-slot="card-description" data-box="70 16 128 218">This week</div>
        </div>
        <div data-slot="card-content" data-box="395 50 112 252">
          <h4 data-box="48 15 128 253">Oldest</h4>
          <p data-box="305 16 130 281">Three requests waited more than two days.</p>
        </div>
      </div>
      <div data-slot="card" data-box="395 113 523 176">
        <div data-box="355 20 543 194"><h3 data-box="62 18 543 195">Store 1</h3><p data-box="41 15 856 197">Austin</p></div>
        <p data-box="104 33 543 222">$12.4k</p>
      </div>
    </div>`;
    const labels = () => runInPage({ view: "desktop" }).cardSpace.map(({ label }) => label);
    expect(labels()).toEqual(["Escalations", "Store 1"]);
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="600 121 728 176">
        <div data-slot="card-header" data-box="600 44 728 192">
          <div data-slot="card-title" data-box="96 18 744 193">Escalations</div>
          <div data-slot="card-description" data-box="70 16 744 218">This week</div>
          <div data-slot="card-action" data-box="92 36 1220 192"><button data-box="62 16 1235 202">View all</button></div>
        </div>
        <div data-slot="card-content" data-box="600 20 728 252">
          <p data-box="485 16 744 254">Three requests waited more than two days for a first reply this week.</p>
        </div>
      </div>
    </div>`;
    expect(labels()).toEqual(["Escalations"]);
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="1408 169 16 8">
        <div data-slot="card" data-box="1358 101 41 33"><h2 data-box="144 26 58 70">Inner heading</h2></div>
        <div data-slot="card-title" data-box="107 17 33 142">Outer after inner</div>
      </div>
    </div>`;
    expect(labels()).toEqual(["Outer after inner", "Inner heading"]);
  });

  it("keeps no gutter past a section title in any column, so only an untitled section's gap mixes gutters", () => {
    layOut();
    const totals = [
      figureCard("Revenue", 73, 0, 92.59),
      figureCard("Orders", 57, 1, 92.59),
      figureCard("Average order", 121, 2, 92.59),
    ].join("");
    const stores = (y: number) =>
      [
        figureCard("Store 1", 62, 0, y),
        figureCard("Store 2", 62, 1, y),
        figureCard("Store 3", 62, 2, y),
      ].join("");
    document.body.innerHTML = `<div id="root">${totals}<h2 data-box="66 21 112 275">Stores</h2>${stores(315.53)}</div>`;
    const titled = messagesOf("mixed-gutters");
    document.body.innerHTML = `<div id="root">${totals}${stores(273.44)}</div>`;
    expect([titled, messagesOf("mixed-gutters")]).toEqual([
      [],
      ['Cards sit 16px apart ("Revenue" and "Orders") and 64px apart ("Revenue" over "Store 1").'],
    ]);
  });

  it("measures the gap under a grid's row from its tallest card, so only rows set further apart mix gutters", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="600 187.53 112 92.59">
        <h3 data-box="69 18 132 112">Request</h3>
        <p data-box="9 16 132 144">a</p><p data-box="9 16 132 165">b</p><p data-box="8 16 132 185">c</p>
        <p data-box="9 16 132 205">d</p><p data-box="9 16 132 226">e</p><p data-box="5 16 132 246">f</p>
      </div>
      <div data-slot="card" data-box="600 86.05 728 92.59"><h3 data-box="65 18 748 112">Contact</h3><p data-box="67 16 748 144">12 orders</p></div>
      <div data-slot="card" data-box="600 86.05 112 296.13"><h3 data-box="49 18 132 315">Notes</h3><p data-box="67 16 132 348">12 orders</p></div>
      <div data-slot="card" data-box="600 86.05 728 296.13"><h3 data-box="61 18 748 315">History</h3><p data-box="67 16 748 348">12 orders</p></div>
    </div>`;
    const uneven = messagesOf("mixed-gutters");
    const store = (name: string, column: number, y: number) => {
      const { x, width } = THIRDS[column];
      return `<div data-slot="card" data-box="${width} 86.05 ${x} ${y}"><h3 data-box="21 18 ${x + 20} ${y + 19}">${name}</h3><p data-box="67 16 ${x + 20} ${y + 51}">12 orders</p></div>`;
    };
    document.body.innerHTML = `<div id="root">
      ${store("S1", 0, 92.59)}${store("S2", 1, 92.59)}${store("S3", 2, 92.59)}
      ${store("S4", 0, 203.64)}${store("S5", 1, 203.64)}${store("S6", 2, 203.64)}
    </div>`;
    expect([uneven, messagesOf("mixed-gutters")]).toEqual([
      [],
      ['Cards sit 16px apart ("S1" and "S2") and 25px apart ("S1" over "S4").'],
    ]);
  });
});

describe("collectFacts' spread rows", () => {
  const STAFF_CARD = `<div id="root">
      <div data-slot="card" data-box="1216 200 0 0">
        <h3 data-box="120 20 20 20">Staff per store</h3>
        <button data-box="160 30 1036 15">Fewest staff</button>
        <button data-box="1176 48 20 56"><span data-box="160 16 20 62">Taipei Garden Boba</span><span data-box="113 15 20 82">Taipei · BBS-0112</span><span data-box="128 8 1000 75" style="background-color: rgb(241, 241, 243)"></span><span data-box="60 16 1136 71">4 active</span></button>
        <p data-box="120 20 20 120">Avery Chen</p><p data-box="60 20 220 120">Barista</p>
      </div>
    </div>`;

  it("marks a pair in a card's head as the head's", () => {
    layOut();
    document.body.innerHTML = STAFF_CARD;
    expect(runInPage({ view: "desktop" }).spreads.filter(({ head }) => head)).toEqual([
      {
        label: "Staff per store",
        gap: 896,
        left: "Staff per store",
        right: "Fewest staff",
        head: true,
        figure: false,
        cardWidth: 1216,
        holderWidth: 1216,
      },
    ]);
  });

  it("reads a row drawn as a button by its name and its bar, not as one control", () => {
    layOut();
    document.body.innerHTML = STAFF_CARD;
    expect(runInPage({ view: "desktop" }).spreads.filter(({ head }) => !head)).toEqual([
      {
        label: "Staff per store",
        gap: 820,
        left: "Taipei Garden Boba",
        right: null,
        head: false,
        figure: false,
        cardWidth: 1216,
        holderWidth: 1176,
      },
    ]);
  });

  it("passes two form fields side by side, each a label over its own control, and fails a name far from its button", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <section aria-label="Transfer" data-slot="card" data-box="1216 180 112 176">
        <h2 data-box="80 22 132 196">Transfer</h2>
        <div data-box="1176 62 132 238">
          <div data-box="560 62 132 238"><label data-box="96 20 132 238">Sending store</label><input role="combobox" data-box="560 36 132 264"></div>
          <div data-box="560 62 748 238"><label data-box="108 20 748 238">Receiving store</label><input role="combobox" data-box="560 36 748 264"></div>
        </div>
      </section>
    </div>`;
    const fields = messagesOf("spread-row");
    document.body.innerHTML = `<div id="root">
      <section aria-label="Running short" data-slot="card" data-box="1216 120 112 176">
        <h2 data-box="120 22 132 196">Running short</h2>
        <div data-box="1176 36 132 238"><span data-box="180 20 132 246">Bangkok Garden Boba · milk</span><button data-box="130 36 1178 238">Send stock here</button></div>
      </section>
    </div>`;
    expect([fields, messagesOf("spread-row")]).toEqual([
      [],
      [
        'In "Running short", "Bangkok Garden Boba · milk" and "Send stock here" sit 866px apart in one row with nothing between, over 320px.',
      ],
    ]);
  });

  it("passes a full-width chart's Split aside of a Legend and a FigureList, and fails figures held at the ends of the card", () => {
    layOut();
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="1216 284 112 176">
        <h3 data-box="151 18 132 195">Sales by category</h3><p data-box="67 15 1241 197">April 2026</p>
        <svg data-box="550 220 132 224"><rect data-box="183 180 142 244"></rect><rect data-box="183 140 407 284"></rect></svg>
        <div data-box="606 134 702 267">
          <ul data-box="606 74 702 267">
            <li data-box="606 37 702 267"><span data-box="10 10 702 280" style="background-color: rgb(80, 158, 227)"></span><span data-box="55 16 722 277">Milk tea</span><span data-box="64 16 1244 277">$61,200</span></li>
            <li data-box="606 36 702 304"><span data-box="10 10 702 318" style="background-color: rgb(136, 191, 77)"></span><span data-box="58 16 722 314">Fruit tea</span><span data-box="64 16 1244 314">$40,118</span></li>
          </ul>
          <div data-slot="separator" data-box="606 1 702 351" style="background-color: rgb(220, 223, 224)"></div>
          <dl data-box="606 49 702 352">
            <dt data-box="37 15 702 363">Gross</dt><dd data-box="62 15 1246 363">$101,318</dd>
            <dt data-box="23 15 702 384">Net</dt><dd data-box="54 15 1254 384">$96,204</dd>
          </dl>
        </div>
      </div>
    </div>`;
    const split = messagesOf("spread-row");
    document.body.innerHTML = `<div id="root">
      <div data-slot="card" data-box="1216 105 112 176">
        <h3 data-box="50 18 132 195">Totals</h3>
        <div data-box="1176 20 132 224"><span data-box="61 16 132 226">Revenue</span><span data-box="67 16 1241 226">$167,393</span></div>
        <div data-box="1176 20 132 244"><span data-box="47 16 132 246">Orders</span><span data-box="40 16 1268 246">8,214</span></div>
      </div>
    </div>`;
    expect([split, messagesOf("spread-row")]).toEqual([
      [],
      [
        'In "Totals", "Orders" and "8,214" sit 1089px apart in one row with nothing between, over 320px, and 1 more row like it.',
      ],
    ]);
  });
});
