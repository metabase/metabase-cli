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
      overflowing: [],
      loading: 0,
      lists: [{ label: "Stores", rows: 30, paged: false }],
      metabaseTables: [],
      legends: [],
      textPairs: [],
    });
  });

  it("reads each Metabase table's heading and body rows", () => {
    layOut();
    document.body.innerHTML = `<section><h2>Largest claims</h2><div data-testid="table-root" data-box="600 200">
      <div data-testid="table-header">
        <div role="columnheader" data-header-id="employee" data-box="200 36">Employee</div>
      </div>
      <div data-testid="table-body">
        <div role="row"><div role="gridcell" data-column-id="employee">Ana Ruiz</div></div>
        <div role="row"><div role="gridcell" data-column-id="employee">Ben Ito</div></div>
      </div>
    </div></section>`;
    const facts = runInPage({ view: "desktop", listMax: 25 });
    expect(facts).toMatchObject({ metabaseTables: [{ label: "Largest claims", rows: 2 }] });
  });
});
