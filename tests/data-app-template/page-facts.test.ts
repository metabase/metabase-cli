import { afterEach, describe, expect, it, vi } from "vitest";

import {
  collectFacts,
  pageScript,
} from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import type { CollectArgs } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import { PAGE_HELPERS } from "../../packages/cli/skill-data/data-app/template/scripts/render/page";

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
