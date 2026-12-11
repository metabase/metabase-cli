import { describe, expect, it } from "vitest";

import {
  briefPlaybook,
  checkActions,
  checkApp,
  checkBrief,
  checkCss,
  checkSource,
  formatFinding,
} from "./design-rules";

const APP = "src/App.tsx";
const CSS = "src/app.module.css";

function words(count: number): string {
  return Array.from({ length: count }, () => "word").join(" ");
}

describe("checkSource", () => {
  it("flags a color literal outside the look's files, and allows it inside them", () => {
    const code = 'const style = { color: "#B0263E", background: "rgb(0, 0, 0)" };';
    expect([checkSource(APP, code), checkSource("src/look.ts", code)]).toEqual([
      [
        {
          file: APP,
          line: 1,
          rule: "color-literal",
          message: 'A color literal outside the look: "#B0263E".',
        },
        {
          file: APP,
          line: 1,
          rule: "color-literal",
          message: 'A color literal outside the look: "rgb(0, 0, 0)".',
        },
      ],
      [],
    ]);
  });

  it("flags a part drawn as a card inside another, by name or by class", () => {
    const code = [
      "export const A = () => (",
      '  <Panel title="Stores">',
      '    <Panel title="Inner">x</Panel>',
      "    <div className={styles.card}>",
      "      <div className={styles.storeTile}>y</div>",
      "    </div>",
      "  </Panel>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 3,
        rule: "nested-card",
        message: "A <Panel> inside a <Panel>: a card in a card.",
      },
      {
        file: APP,
        line: 4,
        rule: "nested-card",
        message: "A <div> inside a <Panel>: a card in a card.",
      },
      {
        file: APP,
        line: 5,
        rule: "nested-card",
        message: "A <div> inside a <div>: a card in a card.",
      },
    ]);
  });

  it("allows a card a part's prop renders beside it, and a header inside a card", () => {
    const code = [
      "export const A = () => (",
      '  <RecordPane title="Leeds" action={<ActionPanel title="Flag" actions={null} onSubmit={save} />}>',
      "    <div className={styles.cardHeader}>z</div>",
      "  </RecordPane>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([]);
  });

  it("flags emoji in UI text", () => {
    expect(checkSource(APP, "export const A = () => <p>Ready 🚀</p>;")).toEqual([
      { file: APP, line: 1, rule: "emoji", message: 'Emoji in UI text: "🚀".' },
    ]);
  });

  it("flags a raw id rendered as a child, a rendered prop or literal text", () => {
    const code = [
      "export const A = () => (",
      "  <div key={row.id} onClick={() => open(row.order_id)}>",
      "    <span>{row.store_id}</span>",
      "    <ListRow name={`Customer ${row.customerId}`} selected={false} onSelect={pick} />",
      "    <p>store_12 is late</p>",
      "    {selected === row.store_id && <Pill>Open</Pill>}",
      "  </div>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      { file: APP, line: 3, rule: "raw-id", message: "Shows a raw id: row.store_id." },
      { file: APP, line: 4, rule: "raw-id", message: "Shows a raw id: row.customerId." },
      { file: APP, line: 5, rule: "raw-id", message: 'Shows a raw id: "store_12".' },
    ]);
  });

  it("flags a raw column name in UI text, and allows one passed to humanize", () => {
    const code = [
      "export const A = () => (",
      "  <StatStrip>",
      '    <Stat label="net_revenue" value={total} />',
      '    <span>{humanize("prep_minutes")}</span>',
      "  </StatStrip>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 3,
        rule: "snake-case",
        message: 'A raw column name in UI text: "net_revenue".',
      },
    ]);
  });

  it("flags a fixed width on a chart or in a style, and allows a measured one", () => {
    const code = [
      "export const A = () => (",
      '  <div style={{ width: "960px", minWidth: 200 }}>',
      "    <StaticQuestion card={card} width={600} height={320} />",
      "    <StaticQuestion card={card} width={width} height={320} />",
      "  </div>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      { file: APP, line: 2, rule: "fixed-width", message: "A fixed width of 960px." },
      { file: APP, line: 3, rule: "fixed-width", message: "A fixed width of 600px." },
    ]);
  });

  it("flags too much fixed text in one region, more for a chapter, none for speaker notes", () => {
    const code = [
      "export const A = () => (",
      "  <>",
      '    <Panel title="Stores">',
      `      <p>${words(70)}</p>`,
      "    </Panel>",
      '    <Chapter label="The year" headline="A good year">',
      `      <p>${words(100)}</p>`,
      "    </Chapter>",
      `    <Slide headline="Sales grew" notes={<p>${words(80)}</p>} />`,
      "  </>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 3,
        rule: "text-heavy",
        message: "71 words of fixed text in one <Panel>, over 60.",
      },
    ]);
  });

  it("flags a portal into the document body", () => {
    const code = "export const A = () => createPortal(<Menu />, document.body);";
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 1,
        rule: "portal",
        message: "A portal into the document, outside the app's tokens.",
      },
    ]);
  });
});

describe("long-list", () => {
  it("flags a page over 10 rows and a lane over 12 cards, through a literal or a constant", () => {
    const code = [
      "const LANE_CARDS = 40;",
      "export const A = () => (",
      "  <>",
      '    <ListPane title="Regions" label="Regions" pageSize={25}>x</ListPane>',
      '    <Lane title="Open" limit={LANE_CARDS}>x</Lane>',
      '    <ActionTable label="Requests" columns={columns} rows={rows} rowKey={key} actions={act} pageSize={10} />',
      '    <Lane title="Done" limit={12}>x</Lane>',
      "  </>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 4,
        rule: "long-list",
        message: "A <ListPane>'s `pageSize` shows 25 rows at once, over 10.",
      },
      {
        file: APP,
        line: 5,
        rule: "long-list",
        message: "A <Lane>'s `limit` shows 40 rows at once, over 12.",
      },
    ]);
  });

  it("holds a hand-paged table to 10 rows", () => {
    const code = [
      "const TABLE_PAGE = 25;",
      "export function A() {",
      "  const [shown, setShown] = useState(TABLE_PAGE);",
      '  const { visible } = usePages(rows, 12, "Stores");',
      "  return null;",
      "}",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 3,
        rule: "long-list",
        message: "A list paged by `shown` shows 25 rows at once, over 10.",
      },
      {
        file: APP,
        line: 4,
        rule: "long-list",
        message: "usePages shows 12 rows at once, over 10.",
      },
    ]);
  });

  it("leaves the parts file's own defaults alone", () => {
    const code =
      "const PAGE_SIZE = 25;\nexport const useRows = () => usePages(rows, PAGE_SIZE, label);";
    expect(checkSource("src/ui.tsx", code)).toEqual([]);
  });
});

describe("chart-settings", () => {
  it("flags a chart card without visualizationSettings, not a table or a chart that has them", () => {
    const code = [
      "export function A() {",
      '  const trend = useMemo(() => ({ query, visualization: "line" }), [query]);',
      '  const list = useMemo(() => ({ query, visualization: "table" }), [query]);',
      "  const bars = useMemo(",
      "    () => ({",
      "      query,",
      '      visualization: "bar",',
      '      visualizationSettings: chartSettings({ measure: "count", xTitle: "", yTitle: "Orders" }),',
      "    }),",
      "    [query],",
      "  );",
      "  return null;",
      "}",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 2,
        rule: "chart-settings",
        message: "A chart card with Metabase's default axis titles and series color.",
      },
    ]);
  });
});

describe("pie-phone", () => {
  it("flags a pie at every width, not one that draws as a row on a phone", () => {
    const code = [
      "export function A() {",
      "  const narrow = useNarrow();",
      '  const fixed = { query, visualization: "pie", visualizationSettings: { "pie.metric": "count" } };',
      '  const switched = { query, visualization: narrow ? "row" : "pie", visualizationSettings: settings };',
      "  return null;",
      "}",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 3,
        rule: "pie-phone",
        message: "A pie at every width: on a phone its legend loses the names.",
      },
    ]);
  });
});

describe("state-color", () => {
  it("flags a state's fill set as a chart's or a word's color, not its ink or the look's series", () => {
    const code = [
      "const steps = {",
      '  "waterfall.increase_color": tokens.positive,',
      '  "waterfall.decrease_color": tokens.charts[1],',
      "};",
      "const note = { color: tokens.negative };",
      "const ink = { color: tokens.negativeInk };",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 2,
        rule: "state-color",
        message: `A state's fill set as a color: "waterfall.increase_color": tokens.positive.`,
      },
      {
        file: APP,
        line: 5,
        rule: "state-color",
        message: "A state's fill set as a color: color: tokens.negative.",
      },
    ]);
  });
});

describe("lone-nav", () => {
  it("flags an AppShell nav mapped from one page, and a hand-built nav of one link", () => {
    const code = [
      'const PAGES = [{ id: "overview", label: "Overview" }] as const;',
      "export const App = () => (",
      '  <AppShell name="Boba" nav={PAGES.map((page) => <NavItem key={page.id} label={page.label} onSelect={go} />)}>',
      "    <nav>",
      '      <a href="/">Overview</a>',
      "    </nav>",
      "  </AppShell>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      { file: APP, line: 3, rule: "lone-nav", message: "A nav of 1 page, under 2." },
      { file: APP, line: 4, rule: "lone-nav", message: "A nav of 1 page, under 2." },
    ]);
  });

  it("passes a nav of two pages, and one whose pages this file can't count", () => {
    const code = [
      "export const App = () => (",
      '  <AppShell name="Boba" nav={<><NavItem label="Overview" onSelect={go} /><NavItem label="Stores" onSelect={go} /></>}>',
      "    <nav>{pages.map((page) => <a key={page.path} href={page.path}>{page.label}</a>)}</nav>",
      "  </AppShell>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([]);
  });
});

describe("read-only-table", () => {
  it("flags an ActionTable of plain text cells with no decision, not one with a decision or a custom cell", () => {
    const code = [
      'const flags = [{ header: "Store", cell: (row) => row.store }];',
      'const prep = [{ header: "Prep", cell: (row) => <InlineBar value={row.prep} max={20} marker={9}>{row.prep}</InlineBar> }];',
      "export const A = () => (",
      "  <>",
      '    <ActionTable label="Open flags" columns={flags} rows={rows} rowKey={key} />',
      '    <ActionTable label="Prep" columns={prep} rows={rows} rowKey={key} />',
      '    <ActionTable label="Requests" columns={flags} rows={rows} rowKey={key} actions={act} />',
      '    <ActionTable label="Stores" columns={flags} rows={rows} rowKey={key} onOpen={open} />',
      '    <ActionTable label="Queue" columns={flags} rows={rows} rowKey={key} bulkActions={bulk} />',
      '    <ActionTable label="Imported" columns={imported} rows={rows} rowKey={key} />',
      "  </>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 5,
        rule: "read-only-table",
        message: "An <ActionTable> with no decision and no cell Metabase can't draw.",
      },
    ]);
  });
});

describe("row-primary", () => {
  it("flags a filled button in an ActionTable's row actions, not a quiet one or a bulk action", () => {
    const code = [
      "export const A = () => (",
      "  <>",
      "    <ActionTable",
      '      label="Requests"',
      '      actions={(row) => <Button variant="primary" onClick={() => approve(row)}>Approve</Button>}',
      "    />",
      "    <ActionTable",
      '      label="Flags"',
      "      actions={(row) => <Button onClick={() => resolve(row)}>Resolve</Button>}",
      '      bulkActions={(rows) => <Button variant="primary">Resolve selected</Button>}',
      "    />",
      "  </>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 5,
        rule: "row-primary",
        message: "A filled button on every row of an <ActionTable>.",
      },
    ]);
  });
});

// A chart question on a card, as data-app-data builds one.
function chart(name: string, visualization: string): string {
  return [
    `export function ${name}() {`,
    `  const card = useMemo(() => ({ query, visualization: "${visualization}" }), [query]);`,
    "  return <StaticQuestion card={card} height={320} />;",
    "}",
  ].join("\n");
}

const sources = (entries: Record<string, string>) => new Map(Object.entries(entries));

describe("checkActions", () => {
  const ACTIONS = [
    'import { defineAction } from "@metabase/embedding-sdk-react/data-app";',
    'export const approveRequest = defineAction({ entityId: "a", kind: "row/update", table: requests });',
    'export const flagStore = defineAction({ entityId: "b", kind: "row/create", table: flags });',
  ].join("\n");

  it("passes actions run from the page, by whatever name their execute takes", () => {
    const page = [
      "const { execute, isExecuting } = useAction(approveRequest);",
      "const flag = useAction(flagStore);",
      'async function onApprove() { await execute({ id, status: "approved" }); }',
      "const onFlag = () => flag.execute({ store_id });",
    ].join("\n");
    expect(checkActions(ACTIONS, new Map([["src/App.tsx", page]]))).toEqual([]);
  });

  it("fails an action no page reaches and a hook whose execute is never called", () => {
    const page = [
      "",
      "const { execute: approve, error } = useAction(approveRequest);",
      "return <p>{String(error)}</p>;",
    ].join("\n");
    expect(checkActions(ACTIONS, new Map([["src/App.tsx", page]]))).toEqual([
      {
        file: "src/App.tsx",
        line: 2,
        rule: "action-wiring",
        message: "`approveRequest` is taken with useAction but never run.",
      },
      {
        file: "src/metabase.actions.ts",
        line: 3,
        rule: "action-wiring",
        message: "`flagStore` is defined but no page runs it.",
      },
    ]);
  });

  it("passes an app with no actions file, and the template's empty one", () => {
    const empty = 'import { defineAction } from "@metabase/embedding-sdk-react/data-app";\n';
    expect([checkActions(null, new Map()), checkActions(empty, new Map())]).toEqual([[], []]);
  });
});

describe("checkApp", () => {
  it("passes an app page with two Metabase charts, and asks a story for none", () => {
    const app = sources({ [APP]: `${chart("Trend", "line")}\n${chart("Mix", "bar")}` });
    const story = sources({ [APP]: chart("Trend", "table") });
    expect([checkApp(app, null), checkApp(story, "story-cards")]).toEqual([[], []]);
  });

  it("counts tables, scalars and lists as no chart", () => {
    const app = sources({
      [APP]: [chart("Orders", "table"), chart("Total", "scalar"), chart("Trend", "line")].join(
        "\n",
      ),
    });
    expect(checkApp(app, null)).toEqual([
      {
        file: APP,
        line: 1,
        rule: "chart-floor",
        message: "This page draws 1 Metabase chart, under 2.",
      },
    ]);
  });

  it("counts the charts a page imports, page by page, and a chart prop's every branch", () => {
    const app = sources({
      "src/components/Trend.tsx": chart("Trend", "line"),
      "src/components/Chart.tsx":
        "export const Chart = ({ card }) => <StaticQuestion card={card} height={240} />;",
      "src/pages/Sales.tsx": [
        'import { Trend } from "../components/Trend";',
        'import { Chart } from "../components/Chart";',
        'export const Sales = () => <Chart visualization={wide ? "bar" : "row"} />;',
      ].join("\n"),
      "src/pages/Orders.tsx": [
        'import { Trend } from "../components/Trend";',
        "export const Orders = () => <Trend />;",
      ].join("\n"),
    });
    expect(checkApp(app, null)).toEqual([
      {
        file: "src/pages/Orders.tsx",
        line: 1,
        rule: "chart-floor",
        message: "This page draws 1 Metabase chart, under 2.",
      },
    ]);
  });

  it("holds a monitor to a KPI row and three charts", () => {
    const charts = [chart("Trend", "line"), chart("Mix", "bar")].join("\n");
    const tiles =
      "const Tiles = () => <StatStrip>{kpis.map((kpi) => <Stat {...kpi} />)}</StatStrip>;";
    expect([
      checkApp(sources({ [APP]: charts }), "monitor"),
      checkApp(sources({ [APP]: `${charts}\n${chart("Share", "row")}\n${tiles}` }), "monitor"),
    ]).toEqual([
      [
        {
          file: "BRIEF.md",
          line: 1,
          rule: "signature",
          message:
            "A monitor without its signature: no KPI row: 3 or more `Stat`s or KPI questions; 2 charts, under the 3 a monitor shows.",
        },
      ],
      [],
    ]);
  });

  it("holds an internal app to a record and an action, its charts optional", () => {
    const list = 'const Queue = () => <ListPane label="Queue">{rows}</ListPane>;';
    const record = [
      "const { execute } = useAction(approve);",
      'const Detail = () => <RecordPane title="Order"><Receipt title="Order" lines={lines} /></RecordPane>;',
    ].join("\n");
    expect([
      checkApp(sources({ [APP]: list }), "desk"),
      checkApp(sources({ [APP]: `${list}\n${record}` }), "desk"),
    ]).toEqual([
      [
        {
          file: "BRIEF.md",
          line: 1,
          rule: "signature",
          message:
            "A desk without its signature: no record: a `RecordPane`, a `Receipt` or a `Comparison`; no action: `useAction` run from a button (`data-app-actions`).",
        },
      ],
      [],
    ]);
  });
});

describe("briefPlaybook", () => {
  it("reads a known playbook from its line, and nothing from an unknown one or no brief", () => {
    expect([
      briefPlaybook("# Brief\nPlaybook: monitor\nJob: x"),
      briefPlaybook("Playbook: dashboard"),
      briefPlaybook(null),
    ]).toEqual(["monitor", null, null]);
  });
});

describe("checkCss", () => {
  it("flags color literals, fixed layout widths, transition: all and webfonts", () => {
    const css = [
      '@import url("https://fonts.googleapis.com/css2?family=Inter");',
      "/* #123456 in a comment is fine */",
      ".page {",
      "  width: 1200px;",
      "  max-width: 960px;",
      "  color: #fff;",
      "  grid-template-columns: 400px minmax(0, 1fr);",
      "  transition: all 200ms ease;",
      "}",
      ".grid {",
      "  grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));",
      "  width: 248px;",
      "}",
      "@media (min-width: 900px) {",
      "}",
    ].join("\n");
    expect(checkCss(CSS, css)).toEqual([
      { file: CSS, line: 1, rule: "webfont", message: "A webfont loaded from outside the bundle." },
      { file: CSS, line: 4, rule: "fixed-width", message: "width: 1200px." },
      { file: CSS, line: 6, rule: "color-literal", message: "A color literal outside the look." },
      { file: CSS, line: 7, rule: "fixed-width", message: "A 400px grid column." },
      { file: CSS, line: 8, rule: "transition-all", message: "A transition on all properties." },
    ]);
  });
});

const INK = { name: "Ink", accent: "#4DABF7" };
// The Rut, the five candidates and the roll, P2 holding the look's accent.
const PALETTES = [
  "Rut: Metabase blue on grey; my own first pick, a teal; both excluded",
  "Palettes:",
  "  P1. The drinks: light neutral ground, accent #B5179E, second #2A9D5C, rounded",
  "  P2. The night shift: dark cool ground, accent #4DABF7, second #FFA94D, grotesk",
  "  P3. The streets: light cool ground, accent #D1495B, second #2E86AB, humanist",
  "  P4. The ops floor: mid neutral ground, accent #E07A1F, second #3D5A80, sans",
  "  P5. The customers: light neutral ground, accent #7A3BD1, second #1E9E8F, editorial",
];

function briefWithIdeas(ideas: string[]): string {
  return [
    "Request: Make me a data app from this database.",
    ...ideas,
    "Playbook: desk",
    "Job: approve reorders.",
    "Compositions:",
    "  1. The queue.",
    "  2. The queue by store.",
    "Pick: 1, because it is quickest.",
    "Mirror test: the pending reorders.",
    "Signature: the queue.",
    ...PALETTES,
    "Roll: P2",
    "Look: Ink, the rolled P2: night managers at a dim desk, so dark; Restrained; accent #4DABF7, the sky; second #FFA94D",
    "Waivers: none",
    "Tell the user: Built a Desk.",
  ].join("\n");
}

describe("checkBrief ideas", () => {
  it("asks for three ideas unless the request names its job", () => {
    const two = briefWithIdeas([
      "Ideas: A, because the data has an action.",
      "  A. A desk.",
      "  B. A story.",
    ]);
    expect(checkBrief(briefWithIdeas(["Ideas: none, the request names its job."]), INK)).toEqual(
      [],
    );
    expect(checkBrief(two, INK).map(formatFinding)).toEqual([
      `FAIL brief BRIEF.md:2 2 of 3 ideas: write one of each kind, or "Ideas: none" for a request that names its job. Fix: run \`npm run brief -- --playbook <name>\` to start BRIEF.md, write the Rut line and five candidate palettes, \`npm run roll\`, put the rolled palette's seeds in src/look.ts (data-app-ui, references/visual-design.md, section 2), then fill in every line of BRIEF.md.`,
    ]);
  });
});

describe("checkBrief", () => {
  const LOOK = INK;
  const FIX =
    "Fix: run `npm run brief -- --playbook <name>` to start BRIEF.md, write the Rut line and five candidate palettes, `npm run roll`, put the rolled palette's seeds in src/look.ts (data-app-ui, references/visual-design.md, section 2), then fill in every line of BRIEF.md.";
  const FILLED = [
    "# Brief",
    "",
    "Request: A live ops panel for area managers, with a flag for follow-up.",
    "Ideas: none, the request names its job.",
    "Playbook: monitor",
    "Job: managers check the stores for trouble each morning and flag one.",
    "Compositions:",
    "  1. <LeadPanel> of stores out of stock, the prep-time chart beside it, every store below.",
    "  2. A status table of every store, with a drill panel on the right.",
    "Pick: 1, because the few stores in trouble should be read first.",
    "Mirror test: the flag action and the out-of-stock threshold come from this request.",
    "Signature: the trouble list, worst store first.",
    ...PALETTES,
    "Roll: P2",
    "Look: Ink, the rolled P2: night managers at a dim desk, so dark; Restrained; accent #4dabf7, the sky over the stores; second #FFA94D",
    "Waivers: none",
    "Tell the user: Built a Monitor: managers need the stores in trouble first, with a flag on each.",
  ].join("\n");

  it("passes a filled brief that names its playbook, two compositions and the look", () => {
    expect(checkBrief(FILLED, LOOK)).toEqual([]);
  });

  it("asks for a composed look while the starter look is in place, and for a missing brief", () => {
    const starter = {
      file: "src/look.ts",
      line: 1,
      rule: "brief",
      message: "The starter look: src/look.ts still holds the template's seeds.",
    };
    const missing = { file: "BRIEF.md", line: 1, rule: "brief", message: "BRIEF.md is missing." };
    const STARTER = { name: "starter", accent: "#2F6FD0" };
    expect([checkBrief(FILLED, STARTER), checkBrief(null, STARTER)]).toEqual([
      [starter],
      [starter, missing],
    ]);
  });

  it("flags placeholders, missing lines, a playbook the eval can't read, one composition and another look", () => {
    const brief = [
      "# Brief",
      "Request: <the user's request, in one line>",
      "Playbook: monitor, because it watches stores",
      "Compositions:",
      "  1. A grid of charts.",
      "Pick: 1, because it is the only one.",
      "Look: Ember, because it is warm.",
    ].join("\n");
    expect(checkBrief(brief, LOOK).map(formatFinding)).toEqual([
      `FAIL brief BRIEF.md:1 No "Ideas:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Job:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Mirror test:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Signature:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Rut:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Palettes:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Roll:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Waivers:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Tell the user:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 0 of 5 candidate palettes: write P1 to P5, each from its own reading of the subject. ${FIX}`,
      `FAIL brief BRIEF.md:2 An unfilled placeholder: <the user's request, in one line>. ${FIX}`,
      `FAIL brief BRIEF.md:3 The Playbook line isn't exactly one of desk, monitor, board, form-tool, story-cards, deck, long-read. ${FIX}`,
      `FAIL brief BRIEF.md:4 1 composition: sketch two or three. ${FIX}`,
      `FAIL brief BRIEF.md:7 The Look line doesn't name "Ink", the look in src/look.ts. ${FIX}`,
      `FAIL brief BRIEF.md:7 The Look line doesn't give the accent #4DABF7, the one in src/look.ts. ${FIX}`,
    ]);
  });

  it("asks for the roll, then holds src/look.ts and the Look line to the rolled palette", () => {
    const unrolled = FILLED.replace("Roll: P2", "Roll: <written by npm run roll>");
    const other = FILLED.replace("Roll: P2", "Roll: P3");
    expect([
      checkBrief(unrolled, LOOK).map(formatFinding),
      checkBrief(other, LOOK).map(formatFinding),
    ]).toEqual([
      [
        `FAIL brief BRIEF.md:20 An unfilled placeholder: <written by npm run roll>. ${FIX}`,
        `FAIL brief BRIEF.md:20 No roll: run \`npm run roll\` once the five candidates are written. ${FIX}`,
      ],
      [
        `FAIL brief BRIEF.md:20 src/look.ts's accent #4DABF7 isn't in the rolled P3: build that palette. ${FIX}`,
        `FAIL brief BRIEF.md:21 The Look line doesn't name the rolled P3. ${FIX}`,
      ],
    ]);
  });
});
