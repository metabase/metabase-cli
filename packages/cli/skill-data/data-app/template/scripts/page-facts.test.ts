import { afterEach, describe, expect, it } from "vitest";

import { collectFacts, pageScript } from "./page-facts";
import type { CollectArgs } from "./page-facts";

// The names `pageScript` sets on the global, removed after each test.
const HELPER_NAMES = [
  "__name",
  "isShown",
  "toHex",
  "panelOf",
  "textOf",
  "isBigSvg",
  "scrollsOrFixed",
  "inMetabase",
  "lineCount",
  "cellFacts",
  "cellOf",
  "sectionOf",
  "metabaseRowCount",
  "isFramed",
  "isRuled",
  "backdropOf",
  "isOpaque",
  "itemOf",
  "hasOwnText",
  "cardLabel",
  "cardOf",
  "clipOf",
  "drawsSomething",
  "channelsOf",
  "composite",
  "hexOf",
  "groundOf",
  "opacityOf",
  "tableCardOf",
  "shownLoaders",
  "pickerGroupOf",
  "fillBehind",
  "chevronOf",
  "inTopBand",
];

// Runs the collector as Playwright does: from its source, with only what `pageScript` installed,
// so a helper the page never receives fails here as it would there.
function runInPage(args: CollectArgs): unknown {
  new Function(pageScript())();
  return new Function("args", `return (${String(collectFacts)})(args);`)(args);
}

afterEach(() => {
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
      marks: [],
      bubbles: [],
      periodNamed: null,
      periodControl: false,
      textPairs: [],
      looseTables: [],
    });
  });
});
