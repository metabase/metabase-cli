import { describe, expect, it } from "vitest";

import type { ViewFacts } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import {
  checkRender,
  formatRenderFinding,
  tokenPalette,
} from "../../packages/cli/skill-data/data-app/template/scripts/render-rules";

type RegionFacts = ViewFacts["regions"][number];

// A blue the app's own UI paints, such as its filled button.
const ACCENT_UI = "#2f6fd0";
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
    metabaseTables: [],
    regions: [],
    panels: [],
    uiColors: [ACCENT_UI],
    clips: [],
    legends: [],
    bars: [],
    blankButtons: [],
    marks: [],
    bubbles: [],
    periodNamed: null,
    periodControl: false,
    windows: [],
    textPairs: [],
    ...facts,
  };
}

interface Place {
  top: number;
  height: number;
  left: number;
  section?: string;
}

// A region whose cell, its card, is its own box padded by 40px above.
function region(kind: RegionFacts["kind"], label: string, place: Place): RegionFacts {
  const { top, height, left, section } = place;
  return {
    kind,
    label,
    top,
    bottom: top + height,
    cellTop: top - 40,
    cellLeft: left,
    cellRight: left + 600,
    section: section ?? null,
  };
}

const TREND = region("chart", "Net revenue by month", { top: 400, height: 260, left: 60 });
const SCATTER = region("chart", "Orders and average order", {
  top: 800,
  height: 320,
  left: 60,
  section: "Regions",
});
const RANKED = region("table", "Net revenue by region", {
  top: 800,
  height: 320,
  left: 700,
  section: "Regions",
});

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
    expect(checkRender([view({ charts: [chart] })], TOKENS, null)).toEqual([]);
  });

  it("names what runs past a phone's edge", () => {
    const phone = view({
      view: "mobile",
      viewportWidth: 390,
      pageWidth: 452,
      overflowing: ["−5.6% vs previous month"],
    });
    expect(checkRender([phone], TOKENS, null).map(formatRenderFinding)).toEqual([
      'FAIL overflow mobile The page is 452px wide in a 390px viewport, at "−5.6% vs previous month". Fix: give the element\'s grid or flex parent `min-width: 0`, let its prose wrap, or scroll a wide table inside its own region with `overflow-x: auto`.',
    ]);
  });

  it("flags a series in a color the look doesn't hold, and passes a token's tints and shades", () => {
    const chart = {
      title: "Orders",
      colors: ["#a989c5", "#519ee4", "#a8cff1", "#284f72"],
      texts: [],
    };
    expect(checkRender([view({ charts: [chart] })], TOKENS, null)).toEqual([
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
    expect(checkRender([view({ charts: [chart] })], TOKENS, null)).toEqual([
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
    expect(checkRender([page], TOKENS, null).map((finding) => finding.message)).toEqual([
      'The page shows "Question not found".',
      "2 regions are still loading once the page settled.",
      '"Stores" lists 40 rows with no pager.',
    ]);
  });

  it("fails a chart that shows Metabase's empty native editor", () => {
    const page = view({ bodyText: "Steps by status To run your code, click on the Run button" });
    expect(checkRender([page], TOKENS, null).map((finding) => finding.message)).toEqual([
      'The page shows "To run your code".',
    ]);
  });

  it("says a finding both views share once, except overflow", () => {
    const shared = { bodyText: "Question not found", overflowing: ["Revenue"] };
    const findings = checkRender(
      [view(shared), view({ ...shared, view: "mobile", viewportWidth: 390, pageWidth: 390 })],
      TOKENS,
      null,
    );
    expect(findings.map(({ view: name, rule }) => `${name} ${rule}`)).toEqual([
      "desktop overflow",
      "desktop chart-error",
      "mobile overflow",
    ]);
  });

  it("passes tables after the charts, and a ranked table paired with a chart in its section", () => {
    const flags = region("table", "Open flags", { top: 1300, height: 400, left: 60 });
    const page = view({ regions: [TREND, SCATTER, RANKED, flags] });
    expect(checkRender([page], TOKENS, "monitor")).toEqual([]);
  });

  it("flags a table above the last chart, at both widths, unless the app is internal", () => {
    const flags = region("table", "Open flags", { top: 200, height: 120, left: 60 });
    const regions = [flags, TREND, SCATTER];
    const desktop = view({ regions });
    const phone = view({ view: "mobile", viewportWidth: 390, pageWidth: 390, regions });
    expect(checkRender([desktop, phone], TOKENS, null).map(formatRenderFinding)).toEqual([
      'FAIL tables-last desktop "Open flags" starts at 200px, above charts that end at 1,120px. Fix: move the table under the charts: a page that reports leads with its charts, and only a ranked table paired with a chart in its subject\'s section sits among them.',
    ]);
    expect(checkRender([desktop], TOKENS, "desk")).toEqual([]);
  });

  it("leaves a page with one chart alone", () => {
    const flags = region("table", "Open flags", { top: 200, height: 120, left: 60 });
    expect(checkRender([view({ regions: [flags, TREND] })], TOKENS, null)).toEqual([]);
  });

  it("flags a Metabase table of more than 10 rows on a page that reports, not in an internal app", () => {
    const page = view({
      metabaseTables: [
        { label: "Open flags", rows: 43, columnTexts: [] },
        { label: "Top regions", rows: 10, columnTexts: [] },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      'Metabase\'s table "Open flags" shows 43 rows, past 10.',
    ]);
    expect(checkRender([page], TOKENS, "desk")).toEqual([]);
  });

  it("flags a Metabase table column of money whose cells show bare numbers", () => {
    const claims = {
      label: "Largest claims",
      rows: 3,
      columnTexts: [
        { title: "Employee", cells: ["Ana Ruiz", "Ben Ito"] },
        { title: "Amount", cells: ["1,166,331.6", "<div>", "980.25"] },
        { title: "Total claims", cells: ["12", "9"] },
      ],
    };
    const findings = checkRender([view({ metabaseTables: [claims] })], TOKENS, "desk");
    expect(findings.map(formatRenderFinding)).toEqual([
      'FAIL bare-money desktop Metabase\'s table "Largest claims" shows money as bare numbers: "Amount" ("1,166,331.6"). Fix: format a column of money as money: `column_settings: moneyColumns(["net_amount"], "USD")` from `src/kit/charts.ts`, beside its `"table.columns"`, puts the symbol in every cell.',
    ]);
  });

  it("passes a money column whose cells or title carry its currency", () => {
    const orders = {
      label: "Purchase orders",
      rows: 2,
      columnTexts: [
        { title: "Order amount", cells: ["$1,166,331.60", "$980.25"] },
        { title: "Unit cost ($)", cells: ["12.50", "8.00"] },
        { title: "Shipping (EUR)", cells: ["40.00", "35.50"] },
      ],
    };
    expect(checkRender([view({ metabaseTables: [orders] })], TOKENS, "desk")).toEqual([]);
  });

  it("flags a panel on a fill darker than the light page behind it", () => {
    const pane = { label: "Checks", color: "#e5e3e1", backdrop: "#ffffff" };
    const card = { label: "Request", color: "#f4f4f2", backdrop: "#ffffff" };
    const findings = checkRender([view({ panels: [pane, card] })], TOKENS, "desk");
    expect(findings.map(formatRenderFinding)).toEqual([
      'FAIL dark-panel desktop "Checks" sits on #e5e3e1, darker than the #ffffff behind it. Fix: lay the panel on the page\'s surface, as the other panes are (`Panel` and `ChartCard` do): a panel never sits on a fill darker than the page, and the tint (`bg-brand-subtle`) marks only a picked row or a checked state.',
    ]);
  });

  it("leaves a dark look's panels and a story's filled cards to their design", () => {
    const dark = view({ panels: [{ label: "Checks", color: "#1b1b1d", backdrop: "#2a2a2e" }] });
    const story = view({ panels: [{ label: "Chapter", color: "#2b2118", backdrop: "#ffffff" }] });
    expect([
      ...checkRender([dark], TOKENS, "desk"),
      ...checkRender([story], TOKENS, "deck"),
    ]).toEqual([]);
  });

  it("flags a page whose own UI is all ink and grey", () => {
    const grey = view({ uiColors: ["#ffffff", "#1c1b1a", "#6b6966", "#e6e4e3"] });
    expect(checkRender([grey], TOKENS, "desk").map(formatRenderFinding)).toEqual([
      "FAIL no-colour desktop The app's own UI shows no color: its 4 backgrounds, borders and texts outside Metabase's components and the charts are all ink or grey. Fix: carry the look's color into the app's own UI with at least one of: a category marker from `tokens.charts` beside each row, a status chip toned by `toneFor`, the one filled button, or the accent on the picked row; a tint alone is too pale to count.",
    ]);
  });

  it("passes a page whose own UI holds one hue among its greys", () => {
    const marked = view({ uiColors: ["#ffffff", "#1c1b1a", "#c96a15"] });
    expect(checkRender([marked], TOKENS, "desk")).toEqual([]);
  });

  it("flags a table whose rows run past its card by more than 4px", () => {
    const page = view({
      clips: [
        { label: "Lowest-rated franchises", hidden: 17 },
        { label: "Open claims", hidden: 3 },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map(formatRenderFinding)).toEqual([
      "FAIL table-clipped desktop \"Lowest-rated franchises\" runs 17px past its card, so its last row shows cut. Fix: give a Metabase table's card the height of every row its question's `limit` lets through (a `Chart` sized `{ tableRows: n }` does), or `limit` the question to the rows the card holds; leave its header cells to Metabase.",
    ]);
  });

  it("flags a legend whose labels end in an ellipsis", () => {
    const page = view({
      legends: [
        { chart: "Spend by category", truncated: ["Travel", "Software", "Meals", "Hotels"] },
        { chart: "Claims by team", truncated: [] },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      '"Spend by category" cuts its legend short: "Travel", "Software", "Meals".',
    ]);
  });

  it("flags a page-wide bar in a saturated fill, not a quiet or narrow one, nor a story's", () => {
    const page = view({
      bars: [
        { label: "Claims", width: 1440, color: "#e4570c" },
        { label: "Spend", width: 1440, color: "#ffffff" },
        { label: "Chip", width: 200, color: "#e4570c" },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      'The bar "Claims" fills 1440px with #e4570c.',
    ]);
    expect(checkRender([page], TOKENS, "deck")).toEqual([]);
  });

  it("flags buttons that draw nothing", () => {
    const page = view({ blankButtons: ["Previous page", "Next page", "Next page"] });
    expect(checkRender([page], TOKENS, "desk").map((finding) => finding.message)).toEqual([
      'Buttons that draw nothing: "Previous page", "Next page".',
    ]);
  });

  it("flags a mark that is empty or near-black, not a colored one with a glyph", () => {
    const page = view({
      marks: [
        { label: "Boba network health", color: "#000000", draws: false },
        { label: "Claims", color: "#1c1b1a", draws: true },
        { label: "Spend", color: "#8b4fd6", draws: false },
        { label: "Orders", color: "#8b4fd6", draws: true },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      'The mark beside "Boba network health" is empty and near-black: #000000.',
      'The mark beside "Claims" is near-black: #1c1b1a.',
      'The mark beside "Spend" is empty: #8b4fd6.',
    ]);
  });

  it("flags a bubble scatter of more than 15 points, not one of 15", () => {
    const page = view({
      bubbles: [
        { title: "Franchises by revenue", points: 40 },
        { title: "Top 15 franchises", points: 15 },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map(formatRenderFinding)).toEqual([
      'FAIL crowded-bubbles desktop "Franchises by revenue" sizes 40 points by a column, so the bubbles cover each other. Fix: drop the dot size, or keep the size only for 15 points or fewer, such as the top 10.',
    ]);
  });

  it("flags a monitor whose figures name a month with no period control at its head", () => {
    const page = view({ periodNamed: "Apr 2026" });
    expect(checkRender([page], TOKENS, "monitor").map(formatRenderFinding)).toEqual([
      "FAIL missing-picker desktop The figures are for \"Apr 2026\", but the top bar holds no range bar or period picker. Fix: put a period control on the top bar's right, in `AppShell`'s `period`: a `RangeBar` of date ranges, or a `PeriodPicker` for one period at a time.",
      "FAIL partial-period desktop The figures are for \"Apr 2026\", but no period part says the window it shows, so a partial last period can't be ruled out. Fix: open on the last whole period: build the choices with `completeWindow` or `resolveRange` (`src/kit/periods.ts`), default to the last, and hand the period part the data's last date (`PeriodPicker`'s and `RangeBar`'s `lastDate`, a trend `Chart`'s `window`); a control of your own spreads `windowAttributes({ end, lastDate })` on its element.",
    ]);
  });

  it("passes a monitor with a period control showing a whole period, one naming no month, and a desk naming one", () => {
    const whole = { label: "Month", end: "2026-04-30", lastDate: "2026-05-01T05:59:51+07:00" };
    expect([
      ...checkRender(
        [view({ periodNamed: "Apr 2026", periodControl: true, windows: [whole] })],
        TOKENS,
        "monitor",
      ),
      ...checkRender([view({})], TOKENS, "monitor"),
      ...checkRender([view({ periodNamed: "Apr 2026" })], TOKENS, "desk"),
    ]).toEqual([]);
  });

  it("flags text under its contrast floor once per color pair, with a count", () => {
    const approve = { label: "Approve", color: "#111111", background: "#7c4ddb", large: false };
    const page = view({
      textPairs: [
        approve,
        { ...approve, label: "Approve" },
        { label: "Revenue", color: "#1c1b1a", background: "#ffffff", large: false },
        { label: "How the chain did", color: "#8a8784", background: "#ffffff", large: true },
        { label: "Updated daily", color: "#8a8784", background: "#ffffff", large: false },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map(formatRenderFinding)).toEqual([
      'FAIL low-contrast desktop "Approve" (×2) is #111111 on #7c4ddb: 3.5:1, under 4.5:1. Fix: a filled button\'s label takes `var(--app-on-primary)`; text on a tint takes the ink; muted text stays on the surface.',
      'FAIL low-contrast desktop "Updated daily" is #8a8784 on #ffffff: 3.5:1, under 4.5:1. Fix: a filled button\'s label takes `var(--app-on-primary)`; text on a tint takes the ink; muted text stays on the surface.',
    ]);
  });

  it("flags dark text on a mid-tone fill that WCAG 2's ratio passes, by its lightness contrast", () => {
    const page = view({
      textPairs: [
        { label: "Approve", color: "#000000", background: "#9257d9", large: false },
        { label: "Approve", color: "#ffffff", background: "#9257d9", large: false },
        { label: "Updated daily", color: "#6b6b6b", background: "#ffffff", large: false },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      '"Approve" is #000000 on #9257d9: 4.6:1, but its lightness contrast is Lc 33, under Lc 45.',
    ]);
  });
});
