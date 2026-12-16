import { describe, expect, it } from "vitest";

import type { ViewFacts } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import {
  checkRender,
  formatRenderFinding,
} from "../../packages/cli/skill-data/data-app/template/scripts/render-rules";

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
    ownTables: [],
    metabaseTables: [],
    cardLists: [],
    cardWalls: [],
    legends: [],
    blankButtons: [],
    bubbles: [],
    periodNamed: null,
    windows: [],
    textPairs: [],
    ...facts,
  };
}

const PHONE = { view: "mobile", viewportWidth: 390, pageWidth: 390 } as const;

function messages(facts: Partial<ViewFacts>, playbook: "monitor" | "desk" | null = null): string[] {
  return checkRender([view(facts)], TOKENS, playbook).map((finding) => finding.message);
}

const ACCENT = "#509ee3";
const GREEN = "#88bf4d";

// A filled shape a chart draws, and the bars and charts built from them.
function mark(x: number, y: number, width: number, height: number, fill = ACCENT) {
  return { fill, x, y, width, height };
}

function column(x: number, height: number, fill = ACCENT) {
  return mark(x, 300 - height, 40, height, fill);
}

function row(y: number, width: number) {
  return mark(120, y, width, 20);
}

function barChart(title: string, marks: ReturnType<typeof mark>[]) {
  return { title, colors: [ACCENT], texts: [], turned: [], marks };
}

describe("checkRender", () => {
  it("finds nothing on a page that fits, draws in the look's colors and titles its axes in words", () => {
    const chart = {
      title: "Revenue",
      colors: ["#509ee3", "#4c5773", "#eeeeee"],
      texts: ["Revenue", "Jan"],
      turned: [],
      marks: [],
    };
    expect(checkRender([view({ charts: [chart] })], TOKENS, null)).toEqual([]);
  });

  it("names what runs past a phone's edge, with its fix", () => {
    const phone = view({ ...PHONE, pageWidth: 452, overflowing: ["−5.6% vs previous month"] });
    expect(checkRender([phone], TOKENS, null).map(formatRenderFinding)).toEqual([
      'FAIL overflow mobile The page is 452px wide in a 390px viewport, at "−5.6% vs previous month". Fix: give the element\'s grid or flex parent `min-width: 0`, size it with fr, %, `minmax(0, …)` or max-width rather than a fixed width, let its prose wrap, or scroll a wide table inside its own region with `overflow-x: auto`.',
    ]);
  });

  it("flags a series in a color the look doesn't hold, and passes any token's tints and shades", () => {
    const chart = {
      title: "Orders",
      colors: ["#a989c5", "#519ee4", "#a8cff1", "#284f72", "#ed6e6e"],
      texts: [],
      turned: [],
      marks: [],
    };
    expect(messages({ charts: [chart] })).toEqual([
      '"Orders" draws #a989c5, a color the look doesn\'t hold.',
    ]);
  });

  it("flags a bar chart whose bars come out about the same length, as columns or as rows", () => {
    const charts = [
      barChart("By payment method", [
        column(0, 200),
        column(60, 192),
        column(120, 186),
        column(180, 195),
      ]),
      barChart("By channel", [row(0, 300), row(30, 290), row(60, 284)]),
      barChart("By store", [column(0, 200), column(60, 120), column(120, 60)]),
    ];
    expect(messages({ charts })).toEqual([
      '"By payment method" draws 4 bars within 10% of each other\'s length: a chart that says only "they are about the same".',
      '"By channel" draws 3 bars within 10% of each other\'s length: a chart that says only "they are about the same".',
    ]);
  });

  it("passes even bars over time, a steady trend", () => {
    const chart = {
      ...barChart("Orders by month", [column(0, 200), column(60, 196), column(120, 198)]),
      texts: ["Jan 2026", "Feb 2026", "Mar 2026", "Orders"],
    };
    expect(messages({ charts: [chart] })).toEqual([]);
  });

  it("flags an axis that turns its category labels, past a turned title and turned dates", () => {
    const stores = {
      ...barChart("Revenue by store", []),
      turned: ["Revenue", "Austin", "Bangkok", "Chiang Mai"],
    };
    const months = {
      ...barChart("Orders by month", []),
      turned: ["Orders", "Jan 2026", "Feb 2026", "Mar 2026"],
    };
    expect(messages({ charts: [stores, months] })).toEqual([
      '"Revenue by store" turns 4 labels to fit them on its axis.',
    ]);
  });

  it("flags a card holding two lists, and a wall of cards past their text", () => {
    expect(
      messages({
        cardLists: [{ label: "How orders arrive", lists: 2 }],
        cardWalls: [
          { label: "Franchises side by side", cards: 10, pieces: 11 },
          { label: "Purchase orders", cards: 4, pieces: 8 },
        ],
      }),
    ).toEqual([
      '"How orders arrive" holds 2 tables or lists in one card.',
      '10 cards under "Franchises side by side" hold up to 11 pieces of text each, over 8.',
    ]);
  });

  it("passes a flat series beside another, the contrast its chart shows", () => {
    const chart = barChart("By quarter", [
      column(0, 20),
      column(100, 80),
      column(200, 180),
      column(50, 100, GREEN),
      column(150, 100, GREEN),
      column(250, 98, GREEN),
    ]);
    expect(messages({ charts: [chart] })).toEqual([]);
  });

  it("reads no bars from dots, legend swatches, stacked segments or a background", () => {
    const chart = barChart("Orders", [
      mark(0, 0, 600, 300, "#ffffff"),
      mark(10, 10, 12, 12),
      mark(10, 30, 12, 12),
      mark(10, 50, 12, 12),
      mark(100, 100, 30, 30),
      mark(200, 100, 30, 30),
      mark(300, 100, 30, 30),
      mark(400, 0, 40, 100, GREEN),
      mark(400, 100, 40, 100, "#a989c5"),
      mark(400, 200, 40, 100),
    ]);
    expect(messages({ charts: [chart] })).toEqual([]);
  });

  it("flags Metabase's own axis titles", () => {
    const chart = {
      title: "Orders",
      colors: [],
      texts: ["Created At: Month", "Count", "Orders"],
      turned: [],
      marks: [],
    };
    expect(messages({ charts: [chart] })).toEqual([
      '"Orders" shows Metabase\'s own "Created At: Month", "Count".',
    ]);
  });

  it("flags an error on screen, a stuck loader, a long list with no pager and a paged list past 10", () => {
    const page = {
      bodyText: "Stores Question not found",
      loading: 2,
      lists: [
        { label: "Stores", rows: 40, paged: false },
        { label: "Receipt", rows: 12, paged: false },
        { label: "72 waiting", rows: 25, paged: true },
        { label: "Requests", rows: 10, paged: true },
      ],
    };
    expect(messages(page)).toEqual([
      'The page shows "Question not found".',
      "2 regions are still loading once the page settled.",
      '"Stores" lists 40 rows with no pager.',
      '"72 waiting" shows 25 rows a page, past 10.',
    ]);
  });

  it("says a finding both views share once, except overflow", () => {
    const shared = { bodyText: "Question not found", overflowing: ["Revenue"] };
    const findings = checkRender([view(shared), view({ ...shared, ...PHONE })], TOKENS, null);
    expect(findings.map(({ view: name, rule }) => `${name} ${rule}`)).toEqual([
      "desktop overflow",
      "desktop chart-error",
      "mobile overflow",
    ]);
  });

  it("flags a table the app draws with neither a row control nor a drawn cell, on the desktop alone", () => {
    const ownTables = [
      { label: "Stores to look at", rows: 10, control: false, visual: false },
      { label: "Reorders to approve", rows: 10, control: true, visual: false },
      { label: "Stores by trend", rows: 8, control: false, visual: true },
      { label: "Nothing yet", rows: 0, control: false, visual: false },
    ];
    const findings = checkRender(
      [view({ ownTables }), view({ ownTables, ...PHONE })],
      TOKENS,
      null,
    );
    expect(findings.map(({ view: name, message }) => `${name} ${message}`)).toEqual([
      "desktop \"Stores to look at\" is a table the app draws, with no button on its rows and no cell Metabase's table can't draw.",
    ]);
  });

  it("flags a Metabase table of more than 10 rows on a page that reports, not in an internal app", () => {
    const metabaseTables = [
      { label: "Open flags", rows: 43, columnTexts: [] },
      { label: "Top regions", rows: 10, columnTexts: [] },
    ];
    expect([messages({ metabaseTables }, "monitor"), messages({ metabaseTables }, "desk")]).toEqual(
      [['Metabase\'s table "Open flags" shows 43 rows, past 10.'], []],
    );
  });

  it("flags a money column of bare numbers, not one whose cells or title carry its currency", () => {
    const table = {
      label: "Largest claims",
      rows: 3,
      columnTexts: [
        { title: "Employee", cells: ["Ana Ruiz", "Ben Ito"] },
        { title: "Amount", cells: ["1,166,331.6", "<div>", "980.25"] },
        { title: "Total claims", cells: ["12", "9"] },
        { title: "Order amount", cells: ["$1,166,331.60", "$980.25"] },
        { title: "Unit cost ($)", cells: ["12.50", "8.00"] },
        { title: "Shipping (EUR)", cells: ["40.00", "35.50"] },
      ],
    };
    expect(messages({ metabaseTables: [table] }, "desk")).toEqual([
      'Metabase\'s table "Largest claims" shows money as bare numbers: "Amount" ("1,166,331.6").',
    ]);
  });

  it("flags a cut legend, buttons that draw nothing, and a bubble scatter past 15 points", () => {
    const page = {
      legends: [
        { chart: "Spend by category", truncated: ["Travel", "Software", "Meals", "Hotels"] },
        { chart: "Claims by team", truncated: [] },
      ],
      blankButtons: ["Previous page", "Next page", "Next page"],
      bubbles: [
        { title: "Franchises by revenue", points: 40 },
        { title: "Top 15 franchises", points: 15 },
      ],
    };
    expect(messages(page, "monitor")).toEqual([
      '"Spend by category" cuts its legend short: "Travel", "Software", "Meals".',
      'Buttons that draw nothing: "Previous page", "Next page".',
      '"Franchises by revenue" sizes 40 points by a column, so the bubbles cover each other.',
    ]);
  });

  it("passes a monitor with a period control showing a whole period, one naming no month, and a desk naming one", () => {
    const whole = {
      label: "Month",
      end: "2026-04-30",
      lastDate: "2026-05-01T05:59:51+07:00",
      unit: "month",
    };
    expect([
      ...messages({ periodNamed: "Apr 2026", windows: [whole] }, "monitor"),
      ...messages({}, "monitor"),
      ...messages({ periodNamed: "Apr 2026" }, "desk"),
    ]).toEqual([]);
  });

  it("passes a window ending on its unit's last day, and one of days or of no unit", () => {
    const lastDate = "2026-05-01T05:59:51+07:00";
    const windows = [
      { label: "Orders by week", end: "2026-04-25", lastDate, unit: "week" },
      { label: "Revenue by quarter", end: "2026-03-31", lastDate, unit: "quarter" },
      { label: "Date range", end: "2026-04-29", lastDate, unit: "day" },
      { label: "A picker of its own", end: "2026-04-29", lastDate, unit: null },
    ];
    expect(checkRender([view({ windows })], TOKENS, "monitor")).toEqual([]);
  });

  it("flags a window ending partway through its unit", () => {
    const window = {
      label: "Revenue by month",
      end: "2026-04-15",
      lastDate: "2026-05-01T05:59:51+07:00",
      unit: "month",
    };
    expect(
      checkRender([view({ windows: [window] })], TOKENS, "monitor").map(
        (finding) => finding.message,
      ),
    ).toEqual([
      '"Revenue by month" ends on 2026-04-15, partway through its last month (to 2026-04-30): its last point holds only part of one.',
    ]);
  });

  it("flags text under its contrast floor once per color pair with a count, by WCAG 2's ratio or APCA's lightness", () => {
    const approve = { label: "Approve", color: "#111111", background: "#7c4ddb", large: false };
    const textPairs = [
      approve,
      approve,
      { label: "Revenue", color: "#1c1b1a", background: "#ffffff", large: false },
      { label: "How the chain did", color: "#8a8784", background: "#ffffff", large: true },
      { label: "Updated daily", color: "#8a8784", background: "#ffffff", large: false },
      { label: "Reject", color: "#000000", background: "#9257d9", large: false },
      { label: "Reject", color: "#ffffff", background: "#9257d9", large: false },
    ];
    expect(messages({ textPairs }, "monitor")).toEqual([
      '"Approve" (×2) is #111111 on #7c4ddb: 3.5:1, under 4.5:1.',
      '"Updated daily" is #8a8784 on #ffffff: 3.5:1, under 4.5:1.',
      '"Reject" is #000000 on #9257d9: 4.6:1, but its lightness contrast is Lc 33, under Lc 45.',
    ]);
  });
});
