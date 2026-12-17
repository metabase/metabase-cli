import { describe, expect, it } from "vitest";

import type { ViewFacts } from "../../packages/cli/skill-data/data-app/template/scripts/page-facts";
import {
  checkRender,
  formatRenderFinding,
  pageRefusal,
} from "../../packages/cli/skill-data/data-app/template/scripts/render-rules";
import { brandPairs } from "../../packages/cli/skill-data/data-app/template/scripts/render/low-contrast";
import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import { deriveTokens } from "../../packages/cli/skill-data/data-app/template/src/kit/tokens";
import {
  lookFromInstance,
  readInstanceLook,
} from "../../packages/cli/skill-data/data-app/template/scripts/instance-look";

// The labels on the brand of Metabase's look, the one the template ships.
const METABASE_BRAND = brandPairs(deriveTokens(look));

function view(facts: Partial<ViewFacts>): ViewFacts {
  return {
    view: "desktop",
    viewportWidth: 1440,
    pageWidth: 1440,
    overflowing: [],
    bodyText: "Sales",
    loading: 0,
    lists: [],
    metabaseTables: [],
    legends: [],
    windows: [],
    textPairs: [],
    ...facts,
  };
}

const PHONE = { view: "mobile", viewportWidth: 390, pageWidth: 390 } as const;

function messages(facts: Partial<ViewFacts>): string[] {
  return checkRender([view(facts)], METABASE_BRAND).map((finding) => finding.message);
}

describe("checkRender", () => {
  it("finds nothing on a page that fits", () => {
    expect(checkRender([view({})], METABASE_BRAND)).toEqual([]);
  });

  it("names what runs past a phone's edge, with its fix", () => {
    const phone = view({ ...PHONE, pageWidth: 452, overflowing: ["−5.6% vs previous month"] });
    expect(checkRender([phone], METABASE_BRAND).map(formatRenderFinding)).toEqual([
      'FAIL overflow mobile The page is 452px wide in a 390px viewport, at "−5.6% vs previous month". Fix: give the element\'s grid or flex parent `min-width: 0`, size it with fr, %, `minmax(0, …)` or max-width rather than a fixed width, let its prose wrap, or scroll a wide table inside its own region with `overflow-x: auto`.',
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
    const findings = checkRender([view(shared), view({ ...shared, ...PHONE })], METABASE_BRAND);
    expect(findings.map(({ view: name, rule }) => `${name} ${rule}`)).toEqual([
      "desktop overflow",
      "desktop chart-error",
      "mobile overflow",
    ]);
  });

  it("flags a Metabase table of more than 10 rows", () => {
    const metabaseTables = [
      { label: "Open flags", rows: 43 },
      { label: "Top regions", rows: 10 },
    ];
    expect(messages({ metabaseTables })).toEqual([
      'Metabase\'s table "Open flags" shows 43 rows, past 10.',
    ]);
  });

  it("flags a cut legend", () => {
    const page = {
      legends: [
        { chart: "Spend by category", truncated: ["Travel", "Software", "Meals", "Hotels"] },
        { chart: "Claims by team", truncated: [] },
      ],
    };
    expect(messages(page)).toEqual([
      '"Spend by category" cuts its legend short: "Travel", "Software", "Meals".',
    ]);
  });

  it("passes a window ending on its unit's last day, one of days or of no unit", () => {
    const lastDate = "2026-05-01T05:59:51+07:00";
    const windows = [
      { label: "Orders by week", end: "2026-04-25", lastDate, unit: "week" },
      { label: "Revenue by quarter", end: "2026-03-31", lastDate, unit: "quarter" },
      { label: "Date range", end: "2026-04-29", lastDate, unit: "day" },
      { label: "A picker of its own", end: "2026-04-29", lastDate, unit: null },
    ];
    expect(checkRender([view({ windows })], METABASE_BRAND)).toEqual([]);
  });

  it("flags a window past the data's last whole day, and one ending partway through its unit", () => {
    const lastDate = "2026-05-01T05:59:51+07:00";
    const windows = [
      { label: "Orders by day", end: "2026-05-01", lastDate, unit: "day" },
      { label: "Revenue by month", end: "2026-04-15", lastDate, unit: "month" },
    ];
    expect(messages({ windows })).toEqual([
      '"Orders by day" runs through 2026-05-01, but the data ends at 2026-05-01T05:59:51+07:00: its last period holds only part of it.',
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
    expect(messages({ textPairs })).toEqual([
      '"Approve" (×2) is #111111 on #7c4ddb: 3.5:1, under 4.5:1.',
      '"Updated daily" is #8a8784 on #ffffff: 3.5:1, under 4.5:1.',
      '"Reject" is #000000 on #9257d9: 4.6:1, but its lightness contrast is Lc 33, under Lc 45.',
    ]);
  });

  it("holds the look's label on its exact brand to WCAG 2's ratio alone", () => {
    const pink = deriveTokens(
      lookFromInstance(readInstanceLook('{"application-colors":{"brand":"#D14E89"}}')),
    );
    const save = { label: "Save", color: "#000000", background: "#d14e89", large: false };
    expect([
      checkRender([view({ textPairs: [save] })], brandPairs(pink)),
      messages({ textPairs: [save] }),
    ]).toEqual([
      [],
      ['"Save" is #000000 on #d14e89: 5.2:1, but its lightness contrast is Lc 37, under Lc 45.'],
    ]);
  });
});

describe("pageRefusal", () => {
  it("refuses an HTTP error page and reads a 2xx one", () => {
    expect([pageRefusal(404), pageRefusal(500), pageRefusal(200)]).toEqual([
      "it answered HTTP 404",
      "it answered HTTP 500",
      null,
    ]);
  });
});
