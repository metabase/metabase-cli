import { describe, expect, it } from "vitest";

import { checkRender, formatRenderFinding, tokenPalette } from "./render-rules";
import type { ViewFacts } from "./render-rules";

const TOKENS = { accent: "#509ee3", chart: ["#509ee3", "#88bf4d"], tones: { negative: "#ed6e6e" } };

function view(facts: Partial<ViewFacts>): ViewFacts {
  return {
    view: "desktop",
    viewportWidth: 1440,
    pageWidth: 1440,
    overflowing: [],
    charts: [],
    bodyText: "Sales",
    loading: 0,
    lists: [],
    ...facts,
  };
}

describe("tokenPalette", () => {
  it("collects every hex color in the tokens, however deep", () => {
    expect(tokenPalette(TOKENS)).toEqual(["#509ee3", "#509ee3", "#88bf4d", "#ed6e6e"]);
  });
});

describe("checkRender", () => {
  it("finds nothing on a page that fits, draws in the look's colors and titles its axes in words", () => {
    const chart = {
      title: "Revenue",
      colors: ["#509ee3", "#4c5773", "#eeeeee"],
      texts: ["Revenue", "Jan"],
    };
    expect(checkRender([view({ charts: [chart] })], TOKENS)).toEqual([]);
  });

  it("names what runs past a phone's edge", () => {
    const phone = view({
      view: "mobile",
      viewportWidth: 390,
      pageWidth: 452,
      overflowing: ["−5.6% vs previous month"],
    });
    expect(checkRender([phone], TOKENS).map(formatRenderFinding)).toEqual([
      'FAIL overflow mobile The page is 452px wide in a 390px viewport, at "−5.6% vs previous month". Fix: give the element\'s grid or flex parent `min-width: 0`, let its prose wrap, or scroll a wide table inside its own region with `overflow-x: auto`.',
    ]);
  });

  it("flags a series in a color the look doesn't hold, and passes a token's tints and shades", () => {
    const chart = {
      title: "Orders",
      colors: ["#a989c5", "#519ee4", "#a8cff1", "#284f72"],
      texts: [],
    };
    expect(checkRender([view({ charts: [chart] })], TOKENS)).toEqual([
      {
        view: "desktop",
        rule: "chart-color",
        message: '"Orders" draws #a989c5, a color the look doesn\'t hold.',
      },
    ]);
  });

  it("flags Metabase's own axis titles", () => {
    const chart = {
      title: "Orders",
      colors: [],
      texts: ["Created At: Month", "Count", "Orders by month"],
    };
    expect(checkRender([view({ charts: [chart] })], TOKENS)).toEqual([
      {
        view: "desktop",
        rule: "axis-title",
        message: '"Orders" shows Metabase\'s own "Created At: Month", "Count".',
      },
    ]);
  });

  it("flags an error on screen, a stuck loader and a long list with no pager", () => {
    const page = view({
      bodyText: "Stores Question not found",
      loading: 2,
      lists: [
        { label: "Stores", rows: 40, paged: false },
        { label: "Requests", rows: 40, paged: true },
      ],
    });
    expect(checkRender([page], TOKENS).map((finding) => finding.message)).toEqual([
      'The page shows "Question not found".',
      "2 regions are still loading once the page settled.",
      '"Stores" lists 40 rows with no pager.',
    ]);
  });

  it("fails a chart that shows Metabase's empty native editor", () => {
    const page = view({ bodyText: "Steps by status To run your code, click on the Run button" });
    expect(checkRender([page], TOKENS).map((finding) => finding.message)).toEqual([
      'The page shows "To run your code".',
    ]);
  });

  it("says a finding both views share once, except overflow", () => {
    const shared = { bodyText: "Question not found", overflowing: ["Revenue"] };
    const findings = checkRender(
      [view(shared), view({ ...shared, view: "mobile", viewportWidth: 390, pageWidth: 390 })],
      TOKENS,
    );
    expect(findings.map(({ view: name, rule }) => `${name} ${rule}`)).toEqual([
      "desktop overflow",
      "desktop chart-error",
      "mobile overflow",
    ]);
  });
});
