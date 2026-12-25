import { describe, expect, it } from "vitest";

import type { ViewFacts } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import {
  checkRender,
  formatRenderFinding,
} from "../../packages/cli/skill-data/data-app/template/scripts/render-rules";
import { brandPairs } from "../../packages/cli/skill-data/data-app/template/scripts/render/low-contrast";
import { quoted } from "../../packages/cli/skill-data/data-app/template/scripts/render/rule";
import type { RenderSettings } from "../../packages/cli/skill-data/data-app/template/scripts/render/rule";
import type { Item } from "../../packages/cli/skill-data/data-app/template/scripts/render/rule";
import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import { deriveTokens } from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import {
  lookFromInstance,
  readInstanceLook,
} from "../../packages/cli/skill-data/data-app/template/scripts/instance-look";

const METABASE_BRAND = brandPairs(deriveTokens(look));

const SETTINGS = { brand: METABASE_BRAND, playbook: null };

function view(facts: Partial<ViewFacts>): ViewFacts {
  return {
    view: "desktop",
    appShown: true,
    viewportWidth: 1440,
    pageWidth: 1440,
    overflowing: [],
    cutLeft: [],
    charts: [],
    errorText: "",
    loading: [],
    metabaseTables: [],
    firstScreen: { controls: 0, charts: 0, rows: 0, figures: 0, pickers: 0, blankPickers: 0 },
    periodNamed: null,
    windows: [],
    periodControls: 0,
    textPairs: [],
    cardSpace: [],
    gutters: [],
    pageSpace: [],
    spreads: [],
    ...facts,
  };
}

const PHONE = { view: "mobile", viewportWidth: 390, pageWidth: 390 } as const;

function messages(facts: Partial<ViewFacts>): string[] {
  return checkRender([view(facts)], SETTINGS).map((finding) => finding.message);
}

const ACCENT = "#509ee3";
const GREEN = "#88bf4d";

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
  return { title, texts: [], turned: [], marks };
}

describe("checkRender", () => {
  it("names what runs past a phone's edge, with its fix", () => {
    const phone = view({ ...PHONE, pageWidth: 452, overflowing: ["−5.6% vs previous month"] });
    expect(checkRender([phone], SETTINGS).map(formatRenderFinding)).toEqual([
      'FAIL overflow mobile The page is 452px wide in a 390px viewport, at "−5.6% vs previous month". Fix: give the element\'s grid or flex parent `min-width: 0`, size it with fr, %, `minmax(0, …)` or max-width rather than a fixed width, let its prose and its rows wrap, or scroll a wide table inside its own region with `overflow-x: auto`.',
    ]);
  });

  it("names what is cut off past a phone's left edge, beside what runs past its right", () => {
    const phone = view({ ...PHONE, overflowing: ["Custom range"], cutLeft: ["30 days"] });
    expect(messages(phone)).toEqual([
      'Runs past the right edge: "Custom range".',
      'Runs past the left edge, where no scroll reaches: "30 days".',
    ]);
  });

  it("fails a page whose app never rendered, with its fix", () => {
    const blankPage = view({ appShown: false });
    expect(checkRender([blankPage], SETTINGS).map(formatRenderFinding)).toEqual([
      "FAIL blank desktop The app didn't render: the page shows nothing inside its app root. Fix: read the dev server's output for the build error or the exception that stopped the app, and fix it.",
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

  it("passes even bars over time or stacked on others, a flat series beside another, and dots or swatches", () => {
    const charts = [
      {
        ...barChart("Orders by month", [column(0, 200), column(60, 196), column(120, 198)]),
        texts: ["Jan 2026", "Feb 2026", "Mar 2026", "Orders"],
      },
      barChart("Orders by status", [
        column(0, 200),
        column(60, 196),
        column(120, 192),
        mark(0, 20, 40, 80, GREEN),
        mark(60, 30, 40, 74, GREEN),
        mark(120, 60, 40, 48, GREEN),
      ]),
      barChart("By quarter", [
        column(0, 20),
        column(100, 80),
        column(200, 180),
        column(50, 100, GREEN),
        column(150, 100, GREEN),
        column(250, 98, GREEN),
      ]),
      barChart("Orders", [
        mark(0, 0, 600, 300, "#ffffff"),
        mark(10, 10, 12, 12),
        mark(10, 30, 12, 12),
        mark(10, 50, 12, 12),
        mark(100, 100, 30, 30),
        mark(200, 100, 30, 30),
        mark(300, 100, 30, 30),
      ]),
    ];
    expect(messages({ charts })).toEqual([]);
  });

  it("reads month names as whole words, so categories that start like one are still flat", () => {
    const chart = {
      ...barChart("By team", [column(0, 200), column(60, 196), column(120, 198)]),
      texts: ["Marketing", "Janitorial", "Decorating", "Spend"],
    };
    expect(messages({ charts: [chart] })).toEqual([
      '"By team" draws 3 bars within 10% of each other\'s length: a chart that says only "they are about the same".',
    ]);
  });

  it("flags an axis that turns three category labels, past two and values in order, Metabase's date styles among them", () => {
    const stores = {
      ...barChart("Revenue by store", []),
      turned: ["Austin", "Bangkok", "Chiang Mai"],
    };
    const months = {
      ...barChart("Orders by month", []),
      turned: ["Jan 2026", "Feb 2026", "Mar 2026"],
    };
    const dateStyles = {
      ...barChart("Orders by day", []),
      turned: [
        "1/2026",
        "5 January, 2026",
        "2026/1/5",
        "2026 - Q1",
        "Monday, January 5, 2026",
        "January 5, 2026, 3:00 PM",
      ],
    };
    const hours = {
      ...barChart("Orders by hour", []),
      turned: ["12 AM", "1 AM", "2 PM", "13:00"],
    };
    const counts = {
      ...barChart("Customers by orders placed", []),
      turned: ["0", "1", "12", "$1,200", "-$1,200", "25 – 50"],
    };
    const days = {
      ...barChart("Orders by weekday", []),
      turned: ["Monday", "Tue", "Wed", "Thursday"],
    };
    const weeks = { ...barChart("Orders by week", []), turned: ["1st", "2nd", "21st", "52nd"] };
    const regions = { ...barChart("Revenue by region", []), turned: ["North", "South"] };
    expect(
      messages({ charts: [stores, months, dateStyles, hours, counts, days, weeks, regions] }),
    ).toEqual(['"Revenue by store" turns 3 labels to fit them on its axis.']);
  });

  it("flags a desktop first screen that holds a picker and no data, past a phone's and one that opens on data", () => {
    const picker = { controls: 1, charts: 0, rows: 0, figures: 1, pickers: 0, blankPickers: 0 };
    expect([
      ...messages({ firstScreen: picker }),
      ...messages({ ...PHONE, firstScreen: picker }),
      ...messages({ firstScreen: { ...picker, rows: 8 } }),
      ...messages({ firstScreen: { ...picker, figures: 6 } }),
    ]).toEqual([
      "The first screen holds a control and, until something is picked, no chart, at most 1 table row and under 3 figures.",
    ]);
  });

  it("passes a first screen with no data when the page shows a load error, which chart-error names", () => {
    const picker = { controls: 1, charts: 0, rows: 0, figures: 0, pickers: 0, blankPickers: 0 };
    expect(
      messages({
        firstScreen: picker,
        errorText: "This chart didn’t load. Reload the page to try again.",
      }),
    ).toEqual(['The page shows "didn\'t load".']);
  });

  it("flags a first screen with one row and two figures, and passes one with two rows, three figures or a chart", () => {
    const picker = { controls: 1, charts: 0, rows: 1, figures: 2, pickers: 0, blankPickers: 0 };
    expect([
      ...messages({ firstScreen: picker }),
      ...messages({ firstScreen: { ...picker, rows: 2 } }),
      ...messages({ firstScreen: { ...picker, figures: 3 } }),
      ...messages({ firstScreen: { ...picker, charts: 1 } }),
    ]).toEqual([
      "The first screen holds a control and, until something is picked, no chart, at most 1 table row and under 3 figures.",
    ]);
  });

  it("flags a form whose pickers all open blank, past one with a choice made and a page of another playbook", () => {
    const pickers = { controls: 3, charts: 0, rows: 4, figures: 6, pickers: 2, blankPickers: 2 };
    const form = { ...SETTINGS, playbook: "form-tool" } as const;
    const said = (firstScreen: typeof pickers, settings: RenderSettings) =>
      checkRender([view({ firstScreen })], settings).map((finding) => finding.message);
    expect([
      said(pickers, form),
      said({ ...pickers, blankPickers: 1 }, form),
      said(pickers, SETTINGS),
    ]).toEqual([
      ["The form's 2 pickers all open blank, with nothing chosen until the user picks."],
      [],
      [],
    ]);
  });

  it("flags an error on screen, and stuck loaders by the regions they sit in", () => {
    const page = {
      errorText: "Question not found",
      loading: ["Revenue by month", "Revenue by month", "Orders"],
    };
    expect(messages(page)).toEqual([
      'The page shows "Question not found".',
      '3 regions are still loading once the page settled: "Revenue by month", "Orders".',
    ]);
  });

  it("names three regions still loading, and counts the rest", () => {
    const loading = ["Revenue", "Orders", "Refunds", "Stores", "Staff"];
    expect(messages({ loading })).toEqual([
      '5 regions are still loading once the page settled: "Revenue", "Orders", "Refunds" and 2 more.',
    ]);
  });

  it("flags each title Metabase shows in place of a question, and each error a chart draws in its place", () => {
    const errors = [
      "Question not found",
      "There was a problem with your question",
      "This question didn't finish loading",
      "Your question took too long",
      "We're experiencing server issues",
      "Sorry, you don't have permission to run this query.",
      "There was a problem with this visualization",
      "An error occurred displaying this visualization.",
      "Could not display this chart with this data.",
      "Gauge visualization requires a number.",
      "Pivot tables can only be used with aggregated queries.",
    ];
    const rulesFor = (errorText: string) =>
      checkRender([view({ errorText })], SETTINGS).map(({ rule }) => rule);
    expect(Object.fromEntries(errors.map((error) => [error, rulesFor(error)]))).toEqual(
      Object.fromEntries(errors.map((error) => [error, ["chart-error"]])),
    );
  });

  it("says a finding both views share once, except overflow", () => {
    const shared = { errorText: "Question not found", overflowing: ["Revenue"] };
    const findings = checkRender([view(shared), view({ ...shared, ...PHONE })], SETTINGS);
    expect(findings.map(({ view: name, rule }) => `${name} ${rule}`)).toEqual([
      "desktop overflow",
      "desktop chart-error",
      "mobile overflow",
    ]);
  });

  it("flags a money column of bare numbers, not one whose cells or title carry its currency", () => {
    const table = {
      label: "Largest claims",
      columnTexts: [
        { title: "Employee", cells: ["Ana Ruiz", "Ben Ito"] },
        { title: "Amount", cells: ["1,166,331.6", "<div>", "980.25"] },
        { title: "Total claims", cells: ["12", "9"] },
        { title: "Order amount", cells: ["$1,166,331.60", "$980.25"] },
        { title: "Unit cost ($)", cells: ["12.50", "8.00"] },
        { title: "Shipping (EUR)", cells: ["40.00", "35.50"] },
      ],
    };
    expect(messages({ metabaseTables: [table] })).toEqual([
      'Metabase\'s table "Largest claims" shows money as bare numbers: "Amount" ("1,166,331.6").',
    ]);
  });

  it("passes a window ending on its unit's last day, or of no unit", () => {
    const lastDate = "2026-05-01T05:59:51+07:00";
    const windows = [
      { label: "Revenue by quarter", end: "2026-03-31", lastDate, unit: "quarter" },
      { label: "A picker of its own", end: "2026-04-29", lastDate, unit: null },
    ];
    expect(checkRender([view({ windows })], SETTINGS)).toEqual([]);
  });

  it("flags a window past the data's last whole day, and one ending partway through its unit", () => {
    const lastDate = "2026-05-01T05:59:51+07:00";
    const windows = [
      { label: "Orders by day", end: "2026-05-01", lastDate, unit: "day" },
      { label: "Revenue by month", end: "2026-04-15", lastDate, unit: "month" },
    ];
    expect(messages({ windows })).toEqual([
      '"Orders by day" runs through 2026-05-01, but the data ends at 2026-05-01T05:59:51+07:00: the data covers only part of its last period.',
      '"Revenue by month" ends on 2026-04-15, partway through its last month (to 2026-04-30): its last point holds only part of one.',
    ]);
  });

  it("flags a monitor's chart over time when nothing on the page picks its range", () => {
    const trend = {
      title: "Revenue by month",
      texts: ["Jan 2026", "Feb 2026", "Mar 2026"],
      turned: [],
      marks: [],
    };
    const monitor = { ...SETTINGS, playbook: "monitor" } as const;
    expect(checkRender([view({ charts: [trend] })], monitor)).toEqual([
      {
        view: "desktop",
        rule: "no-range",
        message:
          '"Revenue by month" runs over time, but nothing on the page picks the range it shows.',
        fix: "give the page its range: `RangeBar` (`src/components/app/range-bar.tsx`) above the figures, its presets counted back from the data's last date, and every figure's query over the range it picks; a page that shows one period picks it with `PeriodPicker`",
      },
    ]);
  });

  it("passes a monitor with a period control, one whose axis counts in numbers, and a page of another playbook", () => {
    const trend = {
      title: "Revenue by month",
      texts: ["Jan 2026", "Feb 2026", "Mar 2026"],
      turned: [],
      marks: [],
    };
    const amounts = {
      title: "Orders by size",
      texts: ["1000", "2000", "3000"],
      turned: [],
      marks: [],
    };
    const monitor = { ...SETTINGS, playbook: "monitor" } as const;
    expect([
      checkRender([view({ charts: [trend], periodControls: 1 })], monitor),
      checkRender([view({ charts: [amounts] })], monitor),
      checkRender([view({ charts: [trend] })], SETTINGS),
    ]).toEqual([[], [], []]);
  });

  it("flags text under its contrast floor once per color pair with a count, by WCAG 2's ratio or APCA's lightness", () => {
    const approve = { label: "Approve", color: "#111111", background: "#7c4ddb", large: false };
    const textPairs = [
      approve,
      approve,
      { label: "How the chain did", color: "#8a8784", background: "#ffffff", large: true },
      { label: "Updated daily", color: "#8a8784", background: "#ffffff", large: false },
      { label: "Reject", color: "#000000", background: "#9257d9", large: false },
      { label: "Reject", color: "#ffffff", background: "#9257d9", large: false },
    ];
    expect(messages({ textPairs })).toEqual([
      '"Approve" (×2) is #111111 on #7c4ddb: 3.5:1, under 4.5:1.',
      '"Updated daily" is #8a8784 on #ffffff: 3.5:1, under 4.5:1.',
      '"Reject" is #000000 on #9257d9: 4.6:1, but its lightness contrast is Lc 33, under Lc 45.',
    ]);
  });

  it("holds the look's label on its exact brand to WCAG 2's ratio alone", () => {
    const pink = deriveTokens(
      lookFromInstance(readInstanceLook('{"application-colors":{"brand":"#D14E89"}}'), null),
    );
    const save = { label: "Save", color: "#000000", background: "#d14e89", large: false };
    expect([
      checkRender([view({ textPairs: [save] })], { ...SETTINGS, brand: brandPairs(pink) }),
      messages({ textPairs: [save] }),
    ]).toEqual([
      [],
      ['"Save" is #000000 on #d14e89: 5.2:1, but its lightness contrast is Lc 37, under Lc 45.'],
    ]);
  });
});

function card(label: string, space: Partial<Item<"cardSpace">>): Item<"cardSpace"> {
  return {
    label,
    width: 600,
    charted: false,
    table: false,
    edge: { text: "Oat milk", distance: 20 },
    innerWidth: 560,
    emptiest: 40,
    underHead: true,
    errorText: "",
    ...space,
  };
}

describe("checkRender's card space", () => {
  it("fails text on a card's edge, naming the line, not text inside its padding", () => {
    expect(
      messages({
        cardSpace: [
          card("Waiting for a decision", { edge: { text: "Approve", distance: 0 } }),
          card("Queue", { edge: { text: "Tapioca", distance: 8 } }),
        ],
      }),
    ).toEqual(['"Approve" in "Waiting for a decision" sits 0px from the card\'s edge, under 8px.']);
  });

  it("fails desktop cards set apart by two gaps, quoting each card, and passes one region's gap and a phone's stacked rows", () => {
    const across = {
      first: "Queue",
      second: "Pick and pack",
      across: true,
      charted: false,
      gap: 16,
    };
    const down = {
      first: "Pick and pack",
      second: "The request",
      across: false,
      charted: false,
      gap: 48,
    };
    expect([
      ...messages({ gutters: [across, down] }),
      ...messages({ gutters: [across, { ...down, gap: 20 }] }),
      ...messages({ ...PHONE, gutters: [across, down] }),
    ]).toEqual([
      'Cards sit 16px apart ("Queue" and "Pick and pack") and 48px apart ("Pick and pack" over "The request").',
    ]);
  });

  it("fails one record's cards set a section's gap apart with no title between, past a dashboard's charts", () => {
    const across = {
      first: "The request",
      second: "The customer",
      across: true,
      charted: false,
      gap: 48,
    };
    const down = {
      first: "The request",
      second: "Recent tickets",
      across: false,
      charted: false,
      gap: 48,
    };
    expect([
      ...messages({ gutters: [across, down] }),
      ...messages({
        gutters: [
          { ...across, gap: 16 },
          { ...down, gap: 16 },
        ],
      }),
      ...messages({
        gutters: [
          { ...across, gap: 16 },
          { ...down, first: "The request", second: "Orders by week", across: false, charted: true },
        ],
      }),
    ]).toEqual([
      'Cards sit 48px apart ("The request" and "The customer") with no title between them, a section\'s gap inside one group.',
    ]);
  });

  it("fails a wide card with an empty strip over 30% of its width, past a narrow one, a chart's and a table's", () => {
    const sparse = { width: 1216, innerWidth: 1176, emptiest: 664 };
    expect(
      messages({
        cardSpace: [
          card("Store", sparse),
          card("Notes", { ...sparse, underHead: false }),
          card("Urgent tickets", { width: 480, innerWidth: 440, emptiest: 320 }),
          card("Orders by week", { ...sparse, charted: true }),
          card("Open tickets", { ...sparse, table: true }),
          card("Felix Wong", { width: 852, innerWidth: 812, emptiest: 227 }),
        ],
      }),
    ).toEqual([
      '"Store" leaves a 664px strip of its 1176px width empty under its head, over 30% of it.',
      '"Notes" leaves a 664px strip of its 1176px width empty from top to bottom, over 30% of it.',
    ]);
  });

  it("passes a wide card that shows its query's load error, which chart-error names instead", () => {
    const failed = card("Revenue by month", {
      width: 1216,
      innerWidth: 1176,
      emptiest: 433,
      errorText: "This chart didn’t load. Reload the page to try again.",
    });
    expect(messages({ cardSpace: [failed], errorText: failed.errorText })).toEqual([
      'The page shows "didn\'t load".',
    ]);
  });

  it("fails a desktop page whose content leaves an empty strip over 30% of its column, as a card narrowed alone does", () => {
    expect([
      ...messages({ pageSpace: [{ width: 1216, emptiest: 448 }] }),
      ...messages({ pageSpace: [{ width: 1216, emptiest: 120 }] }),
      ...messages({ ...PHONE, pageSpace: [{ width: 358, emptiest: 200 }] }),
    ]).toEqual([
      "The page's content leaves a 448px strip of its 1216px column empty from top to bottom, over 30% of it.",
    ]);
  });
});

function spread(left: string, right: string | null, gap: number): Item<"spreads"> {
  return {
    label: "Staff per store",
    gap,
    left,
    right,
    head: false,
    figure: false,
    cardWidth: 1216,
    holderWidth: 1216,
  };
}

describe("checkRender's spread rows", () => {
  it("fails neighbours in a card's row over 320px apart once per card, a drawn box unquoted, past its head, closer pairs and a narrow ledger", () => {
    expect(
      messages({
        spreads: [
          spread("Taipei Garden Boba", "4 active", 760),
          spread("Tokyo Central Boba", "4 active", 742),
          { ...spread("Staff per store", "Fewest staff", 875), head: true },
          { ...spread("Opened", "Status", 300), label: "Quality ticket" },
          {
            ...spread("Margin", "$1,414,209.70", 390),
            label: "Margin",
            figure: true,
            cardWidth: 544,
          },
          { ...spread("Store", "42", 760), label: "Headcount", figure: true },
          { ...spread("Brown sugar", null, 640), label: "Stock" },
        ],
      }),
    ).toEqual([
      'In "Staff per store", "Taipei Garden Boba" and "4 active" sit 760px apart in one row with nothing between, over 320px, and 1 more row like it.',
      'In "Headcount", "Store" and "42" sit 760px apart in one row with nothing between, over 320px.',
      'In "Stock", "Brown sugar" and a bar sit 640px apart in one row with nothing between, over 320px.',
    ]);
  });
});

describe("quoted", () => {
  it("reads each run of newlines, separators and terminal codes in a label as one space", () => {
    expect(quoted("Sales\n\nFAIL blank desktop\u2028by store\u001b[2Jnow\u0085end")).toBe(
      '"Sales FAIL blank desktop by store [2Jnow end"',
    );
  });

  it("escapes a quote in a label, so the label ends where its own quote does", () => {
    expect(quoted('The "Top" stores')).toBe('"The \\"Top\\" stores"');
  });

  it("cuts a label past 60 characters at 57, with an ellipsis", () => {
    expect(quoted("x".repeat(61))).toBe(`"${"x".repeat(57)}…"`);
  });
});
