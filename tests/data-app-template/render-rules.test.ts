import { describe, expect, it } from "vitest";

import type { ViewFacts } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import {
  checkRender,
  formatRenderFinding,
  tokenPalette,
} from "../../packages/cli/skill-data/data-app/template/scripts/render-rules";

type TableFacts = ViewFacts["tables"][number];
type RowFacts = TableFacts["rows"][number];
type CellFacts = RowFacts["cells"][number];
type RegionFacts = ViewFacts["regions"][number];
type ButtonFacts = ViewFacts["buttons"][number];
type PeriodPickerFacts = ViewFacts["periodPickers"][number];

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
    tables: [],
    metabaseTables: [],
    buttons: [],
    regions: [],
    panels: [],
    rowLists: [],
    uiColors: [ACCENT_UI],
    clips: [],
    legends: [],
    bars: [],
    buttonFills: [],
    blankButtons: [],
    pickers: [],
    periodPickers: [],
    marks: [],
    bubbles: [],
    periodNamed: null,
    periodControl: false,
    textPairs: [],
    looseTables: [],
    ...facts,
  };
}

interface PickerShape {
  label?: string;
  framed: boolean;
  partsFramed: boolean[];
  heights?: number[];
}

// A period picker's back step, label and next step, each framed or not, by default all 36px.
function periodPicker({
  label = "Apr 2026",
  framed,
  partsFramed,
  heights = [36, 36, 36],
}: PickerShape): PeriodPickerFacts {
  const names = ["Previous month", "Apr 2026", "Next month"];
  return {
    label,
    framed,
    parts: names.map((name, index) => ({
      name,
      height: heights[index],
      framed: partsFramed[index],
    })),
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

interface Place {
  top: number;
  height: number;
  left: number;
  section?: string;
}

// A region whose cell, its card, is its own box padded by 40px above and 20px below.
function region(kind: RegionFacts["kind"], label: string, place: Place): RegionFacts {
  const { top, height, left, section } = place;
  return {
    kind,
    label,
    top,
    bottom: top + height,
    cellTop: top - 40,
    cellBottom: top + height + 20,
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

  it("passes a table of short rows whose figures, dates and headers each hold one line", () => {
    const requests = table(
      [row([cell("Lisbon office Travel · 4 days", { lines: 2 }), cell("$412.50"), ACTIONS])],
      [cell("Claim"), cell("Amount"), cell("")],
    );
    expect(checkRender([view({ tables: [requests] })], TOKENS, null)).toEqual([]);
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
    expect(
      checkRender([view({ tables: [requests] })], TOKENS, null).map(formatRenderFinding),
    ).toEqual([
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
      null,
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
    expect(checkRender([desktop, phone], TOKENS, null).map((finding) => finding.message)).toEqual([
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
    expect(checkRender([view({ buttons })], TOKENS, null).map(formatRenderFinding)).toEqual([
      'FAIL bare-action desktop Buttons that don\'t read as buttons: "Approve" (green label), "Reject" (red label), "View all" (bare colored text). Fix: draw the main verb framed and the second as a ghost, both in neutral ink and 32px high (Approve framed, Reject ghost); green and red mark a chip or a dot, never a button\'s label.',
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

  it("flags cards side by side at different heights at 1440px only", () => {
    const shortRanked = { ...RANKED, bottom: 1060, cellBottom: 1080 };
    const findings = checkRender(
      [
        view({ regions: [SCATTER, shortRanked] }),
        view({
          view: "mobile",
          viewportWidth: 390,
          pageWidth: 390,
          regions: [SCATTER, shortRanked],
        }),
      ],
      TOKENS,
      null,
    );
    expect(findings.map(formatRenderFinding)).toEqual([
      'FAIL pair-heights desktop Cards side by side at different heights: "Orders and average order" 380px, "Net revenue by region" 320px. Fix: give the cards of a row one height (the row\'s grid stretches them, the charts in them at one height), and on a monitor put two charts of different kinds in each section, side by side.',
    ]);
  });

  it("flags a monitor's section of one chart or three side by side", () => {
    const lone = region("chart", "Reviews by rating", {
      top: 1300,
      height: 240,
      left: 60,
      section: "Reviews",
    });
    const three = ["Top products", "Product mix", "Products by month"].map((label, index) =>
      region("chart", label, {
        top: 1700,
        height: 280,
        left: 60 + index * 620,
        section: "Products",
      }),
    );
    const page = view({ regions: [TREND, SCATTER, RANKED, lone, ...three] });
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      'The section "Reviews" holds one chart, not a pair.',
      'The section "Products" puts 3 charts side by side, not a pair.',
    ]);
    expect(checkRender([page], TOKENS, "story-cards")).toEqual([]);
  });

  it("holds a Metabase table to the same column budget, at 1440px and at 390px", () => {
    const flags = { label: "Open flags", columns: 6, rows: 8, columnTexts: [] };
    const phone = view({
      view: "mobile",
      viewportWidth: 390,
      pageWidth: 390,
      metabaseTables: [{ ...flags, columns: 4 }],
    });
    const findings = checkRender([view({ metabaseTables: [flags] }), phone], TOKENS, "monitor");
    expect(findings.map(formatRenderFinding)).toEqual([
      'FAIL column-budget desktop Metabase\'s table "Open flags" shows 6 columns at 1440px, past 5. Fix: show at most 4 data columns at 1440px and 2 at 390px: fold codes, places and dates into the identity cell\'s detail line, leave the rest to the record, and hide what a phone can\'t fit; in a Metabase table, pick them with `"table.columns": tableColumns(shown, hidden)` from `src/kit/charts.ts`, and on a phone (`useNarrow`) move the rest to `hidden`.',
      'FAIL column-budget mobile Metabase\'s table "Open flags" shows 4 columns at 390px, past 3. Fix: show at most 4 data columns at 1440px and 2 at 390px: fold codes, places and dates into the identity cell\'s detail line, leave the rest to the record, and hide what a phone can\'t fit; in a Metabase table, pick them with `"table.columns": tableColumns(shown, hidden)` from `src/kit/charts.ts`, and on a phone (`useNarrow`) move the rest to `hidden`.',
    ]);
  });

  it("flags a Metabase table of more than 10 rows on a page that reports, not in an internal app", () => {
    const page = view({
      metabaseTables: [
        { label: "Open flags", columns: 3, rows: 43, columnTexts: [] },
        { label: "Top regions", columns: 3, rows: 10, columnTexts: [] },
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
      columns: 3,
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
      columns: 3,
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
      'FAIL dark-panel desktop "Checks" sits on #e5e3e1, darker than the #ffffff behind it. Fix: lay the panel on the page\'s surface, a card in `var(--app-surface)` with the border or shadow of the other panes: a panel never sits on a fill darker than the page, and the tint (`var(--app-accent-subtle)`) marks only a picked row or a checked state.',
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

  it("flags clickable rows with no frame, no hairline and no fill", () => {
    const flat = {
      label: "Expense claim 412",
      rows: 10,
      framed: false,
      separated: false,
      filled: false,
    };
    const findings = checkRender([view({ rowLists: [flat] })], TOKENS, "desk");
    expect(findings.map(formatRenderFinding)).toEqual([
      "FAIL flat-list desktop The 10 rows from \"Expense claim 412\" sit with no frame, no hairline between them and no fill, so they don't read as clickable. Fix: put the list in a card like the other panes, bordered or shadowed, each row a `<button>` with `cursor: pointer`, a hover tint under `(hover: hover)` and a focus ring, the picked one filled with `var(--app-accent-subtle)` at the row's radius and marked `aria-selected` or `aria-current`.",
    ]);
  });

  it("passes rows that a frame, a hairline or their own fill sets apart", () => {
    const flat = {
      label: "Expense claim 412",
      rows: 10,
      framed: false,
      separated: false,
      filled: false,
    };
    const lists = [
      { ...flat, framed: true },
      { ...flat, separated: true },
      { ...flat, filled: true },
    ];
    expect(checkRender([view({ rowLists: lists })], TOKENS, "desk")).toEqual([]);
  });

  it("flags a page whose own UI is all ink and grey", () => {
    const grey = view({ uiColors: ["#ffffff", "#1c1b1a", "#6b6966", "#e6e4e3"] });
    expect(checkRender([grey], TOKENS, "desk").map(formatRenderFinding)).toEqual([
      "FAIL no-colour desktop The app's own UI shows no color: its 4 backgrounds, borders and texts outside Metabase's components and the charts are all ink or grey. Fix: carry the look's color into the app's own UI with at least one of: a marker in the chart series (`tokens.charts`) beside each list row by its category, status chips toned by `toneFor`, the one filled button in `var(--app-primary)`, or the accent itself on the picked row; a tint alone is too pale to count.",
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
      'FAIL table-clipped desktop "Lowest-rated franchises" runs 17px past its card, so its last row shows cut. Fix: give a Metabase table\'s card the height of its header and every row it shows (its `limit` × about 36px a row, plus the header), or `limit` the question to the rows the card holds; leave its header cells to Metabase.',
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

  it("flags a region with more than one filled button, a hue or a dark fill", () => {
    const approve = {
      label: "Approve",
      region: "Open claims",
      fill: "#8b4fd6",
      backdrop: "#ffffff",
    };
    const page = view({
      buttonFills: [
        approve,
        { ...approve, fill: "#1c1b1a" },
        { label: "Approve", region: "Decision", fill: "#8b4fd6", backdrop: "#ffffff" },
        { label: "Reject", region: "Decision", fill: "#ffffff", backdrop: "#f4f4f2" },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      '"Open claims" holds 2 filled buttons: "Approve".',
    ]);
  });

  it("flags buttons that draw nothing", () => {
    const page = view({ blankButtons: ["Previous page", "Next page", "Next page"] });
    expect(checkRender([page], TOKENS, "desk").map((finding) => finding.message)).toEqual([
      'Buttons that draw nothing: "Previous page", "Next page".',
    ]);
  });

  it("flags a picker with no chevron, and a monitor's top-bar picker with no steps beside it", () => {
    const picker = { label: "Apr 2026", native: false, chevron: true, inBar: true, steps: true };
    const page = view({
      pickers: [
        picker,
        { ...picker, label: "All regions", chevron: false, inBar: false },
        { ...picker, label: "May 2026", steps: false },
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map(formatRenderFinding)).toEqual([
      'FAIL bare-picker desktop The picker "All regions" draws no chevron of its own. Fix: build the period picker of `layout-blocks.md`: two ghost chevron steps around a framed `<button>` that opens the periods; any other `<select>` takes `appearance: none` and a 14px chevron of its own.',
      'FAIL bare-picker desktop The top bar\'s picker "May 2026" has no step buttons beside it. Fix: build the period picker of `layout-blocks.md`: two ghost chevron steps around a framed `<button>` that opens the periods; any other `<select>` takes `appearance: none` and a 14px chevron of its own.',
    ]);
    expect(checkRender([page], TOKENS, "desk").map((finding) => finding.message)).toEqual([
      'The picker "All regions" draws no chevron of its own.',
    ]);
  });

  it("flags a select whose browser arrow shows, with or without a chevron of its own", () => {
    const picker = { label: "Apr 2026", native: true, chevron: true, inBar: false, steps: true };
    const page = view({
      pickers: [picker, { ...picker, label: "All regions", chevron: false }],
    });
    expect(checkRender([page], TOKENS, "desk").map((finding) => finding.message)).toEqual([
      'The picker "Apr 2026" shows the browser\'s own arrow.',
      'The picker "All regions" shows the browser\'s own arrow.',
    ]);
  });

  it("flags a period picker whose steps and label sit in frames of their own", () => {
    const page = view({
      periodPickers: [
        periodPicker({ framed: false, partsFramed: [true, true, true] }),
        periodPicker({ label: "May 2026", framed: true, partsFramed: [false, true, false] }),
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map(formatRenderFinding)).toEqual([
      'FAIL picker-parts desktop The picker "Apr 2026" frames more than its label: "Previous month", "Next month". Fix: build the period picker of `layout-blocks.md`: the label is its one frame (`1px solid var(--app-border)` on `var(--app-surface)`), the steps are ghost buttons with no border or fill, and all three are 36px tall, 44px under `(pointer: coarse)`.',
      'FAIL picker-parts desktop The picker "May 2026" frames more than its label: the whole picker. Fix: build the period picker of `layout-blocks.md`: the label is its one frame (`1px solid var(--app-border)` on `var(--app-surface)`), the steps are ghost buttons with no border or fill, and all three are 36px tall, 44px under `(pointer: coarse)`.',
    ]);
  });

  it("flags a period picker whose parts stand at different heights", () => {
    const page = view({
      periodPickers: [
        periodPicker({ framed: false, partsFramed: [false, true, false], heights: [32, 38, 32] }),
      ],
    });
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      'The picker "Apr 2026" sets its parts at different heights: "Previous month" 32px, "Apr 2026" 38px, "Next month" 32px.',
    ]);
  });

  it("flags a period picker framed whole around unframed parts", () => {
    const page = view({
      periodPickers: [periodPicker({ framed: true, partsFramed: [false, false, false] })],
    });
    expect(checkRender([page], TOKENS, "monitor").map((finding) => finding.message)).toEqual([
      'The picker "Apr 2026" frames more than its label: the whole picker.',
    ]);
  });

  it("passes a period picker framed at its label alone, its parts within 1px", () => {
    const page = view({
      periodPickers: [
        periodPicker({ framed: false, partsFramed: [false, true, false], heights: [36, 36.5, 36] }),
      ],
    });
    expect(checkRender([page], TOKENS, "monitor")).toEqual([]);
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

  it("flags a monitor whose figures name a month with no period picker at its head", () => {
    const page = view({ periodNamed: "Apr 2026" });
    expect(checkRender([page], TOKENS, "monitor").map(formatRenderFinding)).toEqual([
      'FAIL missing-picker desktop The figures are for "Apr 2026", but the top bar holds no period picker. Fix: add the period picker to the top bar\'s right (_A period picker_ in `layout-blocks.md`).',
    ]);
  });

  it("passes a monitor with a picker, one naming no month, and a desk naming one", () => {
    expect([
      ...checkRender([view({ periodNamed: "Apr 2026", periodControl: true })], TOKENS, "monitor"),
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

  it("flags a table that sits on the page, in no card", () => {
    expect(
      checkRender([view({ looseTables: ["Reorder queue"] })], TOKENS, "monitor").map(
        formatRenderFinding,
      ),
    ).toEqual([
      'FAIL table-outside-card desktop "Reorder queue" sits on the page, in no card. Fix: put the table in a card like the other panes (`layout-blocks.md`, the table block).',
    ]);
  });
});
