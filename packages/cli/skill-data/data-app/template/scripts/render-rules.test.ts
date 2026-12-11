import { describe, expect, it } from "vitest";

import { checkRender, formatRenderFinding, tokenPalette } from "./render-rules";
import type { ButtonFacts, CellFacts, RowFacts, TableFacts, ViewFacts } from "./render-rules";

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
    tables: [],
    buttons: [],
    ...facts,
  };
}

function cell(text: string, facts: Partial<CellFacts> = {}): CellFacts {
  return { text, lines: 1, stampLines: 0, controlsOnly: false, ...facts };
}

const CHECKBOX = cell("<input>", { controlsOnly: true });
const ACTIONS = cell("Approve Reject", { controlsOnly: true });

function row(cells: CellFacts[], height = 56): RowFacts {
  return { height, cells };
}

function table(rows: RowFacts[], headers: CellFacts[] = []): TableFacts {
  return { label: "Requests", headers, rows };
}

function button(label: string, facts: Partial<ButtonFacts>): ButtonFacts {
  return { label, color: "#1f2937", framed: false, filled: false, ...facts };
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

  it("passes a table of short rows whose figures, dates and headers each hold one line", () => {
    const requests = table(
      [row([cell("Lisbon office Travel · 4 days", { lines: 2 }), cell("$412.50"), ACTIONS])],
      [cell("Claim"), cell("Amount"), cell("")],
    );
    expect(checkRender([view({ tables: [requests] })], TOKENS)).toEqual([]);
  });

  it("flags a figure, a date, a stamp or a header that wraps, and passes a two-line name", () => {
    const requests = table(
      [
        row([
          cell("Lisbon office Travel", { lines: 2 }),
          cell("Dec 7, 2026", { lines: 2 }),
          cell("$1,204.00", { lines: 2 }),
          cell("2026-12-07 10:42", { lines: 1, stampLines: 2 }),
        ]),
      ],
      [cell("Requested on", { lines: 2 })],
    );
    expect(checkRender([view({ tables: [requests] })], TOKENS).map(formatRenderFinding)).toEqual([
      'FAIL cell-wrap desktop "Requests" wraps "Requested on", "Dec 7, 2026", "$1,204.00", "2026-12-07 10:42" onto a second line. Fix: keep a figure, a date and a header on one line: `white-space: nowrap`, a short date ("Dec 7") or an age ("4 days"), and fold a column into the identity cell when the rest no longer fit.',
    ]);
  });

  it("flags a body row taller than 72px at 1440px only", () => {
    const requests = table([row([cell("Lisbon office")], 143), row([cell("Porto office")], 72)]);
    const findings = checkRender(
      [
        view({ tables: [requests] }),
        view({ view: "mobile", viewportWidth: 390, pageWidth: 390, tables: [requests] }),
      ],
      TOKENS,
    );
    expect(findings).toEqual([
      {
        view: "desktop",
        rule: "row-height",
        message: '"Requests" has a row 143px tall, past 72px.',
      },
    ]);
  });

  it("counts a row's cells against 5 at 1440px and 3 at 390px, the checkbox and the buttons aside", () => {
    const six = ["Claim", "Team", "Category", "Amount", "Submitted", "Status"].map((text) =>
      cell(text),
    );
    const desktop = view({
      tables: [table([row([CHECKBOX, ...six.slice(0, 5), ACTIONS])], [CHECKBOX, ...six, ACTIONS])],
    });
    const phone = view({
      view: "mobile",
      viewportWidth: 390,
      pageWidth: 390,
      tables: [table([row([CHECKBOX, ...six.slice(0, 4), ACTIONS])])],
    });
    expect(checkRender([desktop, phone], TOKENS).map((finding) => finding.message)).toEqual([
      '"Requests" shows 6 columns at 1440px, past 5, the checkbox and the buttons aside.',
      '"Requests" shows 4 columns at 390px, past 3, the checkbox and the buttons aside.',
    ]);
  });

  it("flags a green or red label and bare colored text, and passes framed, filled and ghost ink buttons", () => {
    const buttons = [
      button("Approve", { color: "#30a054" }),
      button("Reject", { color: "#d64545", framed: true }),
      button("View all", { color: "#2563eb" }),
      button("Skip", { color: "#6b7280" }),
      button("Open", { color: "#2563eb", framed: true }),
      button("Approve all", { color: "#ffffff", filled: true }),
      button("Close", { color: null }),
    ];
    expect(checkRender([view({ buttons })], TOKENS).map(formatRenderFinding)).toEqual([
      'FAIL bare-action desktop Buttons that don\'t read as buttons: "Approve" (green label), "Reject" (red label), "View all" (bare colored text). Fix: draw the main verb framed and the second as a ghost, both in neutral ink and 32px high (Approve framed, Reject ghost); green and red mark a chip or a dot, never a button\'s label.',
    ]);
  });
});
