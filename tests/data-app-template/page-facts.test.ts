import { afterEach, describe, expect, it, vi } from "vitest";

import {
  collectFacts,
  pageScript,
} from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import type { CollectArgs } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import {
  PAGE_HELPERS,
  channelsOf,
} from "../../packages/cli/skill-data/data-app/template/scripts/render/page";

// The names `pageScript` sets on the global, removed after each test.
const HELPER_NAMES = ["__name", "dataAppPage", "dataAppFacts", ...Object.keys(PAGE_HELPERS)];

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
    document.body.innerHTML = `<table><tbody><tr><td>Store 1</td><td><button>Open</button></td></tr></tbody></table>`;
    const facts = runInPage({ view: "mobile" });
    expect(facts).toMatchObject({
      view: "mobile",
      overflowing: [],
      loading: 0,
      textPairs: [],
    });
  });

  it("counts the template's skeleton and a progress bar with no value as loading, not one with a value", () => {
    layOut();
    document.body.innerHTML = [
      '<div data-slot="skeleton" data-box="200 20"></div>',
      '<div role="progressbar" data-box="200 4"></div>',
      '<div role="progressbar" aria-valuenow="40" data-box="200 4"></div>',
    ].join("");
    expect(runInPage({ view: "desktop" })).toMatchObject({ loading: 2 });
  });
});

describe("channelsOf", () => {
  it("reads oklch() and oklab(), Tailwind's colors, as sRGB with their alpha", () => {
    expect([
      channelsOf("oklch(0.627955 0.257683 29.2339)"),
      channelsOf("oklab(1 0 0 / 0.5)"),
      channelsOf("oklch(0% none none)"),
      channelsOf("rgb(12, 34, 56)"),
      channelsOf("lab(50 20 30)"),
    ]).toEqual([[255, 0, 0, 1], [255, 255, 255, 0.5], [0, 0, 0, 1], [12, 34, 56, 1], null]);
  });
});
