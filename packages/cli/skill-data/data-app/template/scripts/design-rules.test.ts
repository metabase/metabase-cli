import { describe, expect, it } from "vitest";

import {
  briefPlaybook,
  checkActions,
  checkApp,
  checkBrief,
  checkCss,
  checkDashboardAction,
  checkManifest,
  checkSource,
  checkSystem,
  formatFinding,
  systemOf,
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

  it("flags a component or a class drawn as a card inside another, by its name", () => {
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

  it("allows a card a component's prop renders beside it, and a header inside a card", () => {
    const code = [
      "export const A = () => (",
      '  <StoreRecord title="Leeds" decision={<DecisionPanel title="Flag" onSubmit={save} />}>',
      "    <div className={styles.cardHeader}>z</div>",
      "  </StoreRecord>",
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
      "    {selected === row.store_id && <Chip>Open</Chip>}",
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
      "  <KpiRow>",
      '    <KpiTile label="net_revenue" value={total} />',
      '    <span>{humanize("prep_minutes")}</span>',
      "  </KpiRow>",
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
  it("flags a page over 10 rows, through a literal or a constant", () => {
    const code = [
      "const TABLE_PAGE = 25;",
      "export function A() {",
      "  const [shown, setShown] = useState(TABLE_PAGE);",
      "  return (",
      "    <>",
      '      <RequestList label="Requests" pageSize={25} />',
      '      <RequestList label="Decided" pageSize={10} />',
      "    </>",
      "  );",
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
        line: 6,
        rule: "long-list",
        message: "A <RequestList>'s `pageSize` shows 25 rows at once, over 10.",
      },
    ]);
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
  it("flags a nav mapped from one page, and a hand-built nav of one link", () => {
    const code = [
      'const PAGES = [{ path: "/", label: "Overview" }] as const;',
      "export const App = () => (",
      "  <>",
      "    <nav>{PAGES.map((page) => <DataAppLink key={page.path} to={page.path}>{page.label}</DataAppLink>)}</nav>",
      "    <nav>",
      '      <a href="/">Overview</a>',
      "    </nav>",
      "  </>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      { file: APP, line: 4, rule: "lone-nav", message: "A nav of 1 page, under 2." },
      { file: APP, line: 5, rule: "lone-nav", message: "A nav of 1 page, under 2." },
    ]);
  });

  it("passes a nav of two pages, and one whose pages this file can't count", () => {
    const code = [
      "export const App = () => (",
      "  <>",
      '    <nav><a href="/">Overview</a><a href="/stores">Stores</a></nav>',
      "    <nav>{pages.map((page) => <a key={page.path} href={page.path}>{page.label}</a>)}</nav>",
      "  </>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([]);
  });
});

describe("read-only-table", () => {
  it("flags a table of plain text cells, not one with a row control or a cell of its own", () => {
    const code = [
      "export const A = () => (",
      "  <>",
      "    <table><tbody>{rows.map((row) => <tr key={row.id}><td>{row.store}</td></tr>)}</tbody></table>",
      "    <table><tbody>{rows.map((row) => <tr key={row.id}><td><button onClick={() => approve(row)}>Approve</button></td></tr>)}</tbody></table>",
      "    <table><tbody>{rows.map((row) => <tr key={row.id} onClick={() => pick(row)}><td>{row.store}</td></tr>)}</tbody></table>",
      "    <table><tbody>{rows.map((row) => <tr key={row.id}><td><PrepBar value={row.prep} /></td></tr>)}</tbody></table>",
      "  </>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 3,
        rule: "read-only-table",
        message: "A <table> with no control on its rows and no cell of its own.",
      },
    ]);
  });
});

describe("state-button", () => {
  it("flags a button toned or styled by a state, not a neutral or a primary one", () => {
    const code = [
      "export const A = () => (",
      "  <>",
      '    <Button tone="positive" onClick={approve}>Approve</Button>',
      "    <button style={{ color: tokens.negativeInk }} onClick={reject}>Reject</button>",
      '    <Button variant="primary" onClick={approve}>Approve</Button>',
      "    <button className={styles.button} onClick={reject}>Reject</button>",
      "    <span style={{ color: tokens.positiveInk }}>Approved</span>",
      "  </>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([
      {
        file: APP,
        line: 3,
        rule: "state-button",
        message: "A <Button> painted in a state's color.",
      },
      {
        file: APP,
        line: 4,
        rule: "state-button",
        message: "A <button> painted in a state's color.",
      },
    ]);
  });

  it("flags a stylesheet rule that paints a button or a decision in a state's color", () => {
    const css = [
      ".rowActions .button[data-tone] {",
      "  color: var(--app-positive-ink);",
      "}",
      ".approve { background: var(--app-positive); }",
      ".primaryButton { background: var(--app-primary); }",
      ".statusLine { color: var(--app-negative-ink); }",
    ].join("\n");
    expect(checkCss(CSS, css)).toEqual([
      {
        file: CSS,
        line: 1,
        rule: "state-button",
        message: "`.rowActions .button[data-tone]` paints a button in a state's color.",
      },
      {
        file: CSS,
        line: 4,
        rule: "state-button",
        message: "`.approve` paints a button in a state's color.",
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
    expect([checkApp(app, null, null), checkApp(story, "story-cards", null)]).toEqual([[], []]);
  });

  it("counts tables, scalars and lists as no chart", () => {
    const app = sources({
      [APP]: [chart("Orders", "table"), chart("Total", "scalar"), chart("Trend", "line")].join(
        "\n",
      ),
    });
    expect(checkApp(app, null, null)).toEqual([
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
    expect(checkApp(app, null, null)).toEqual([
      {
        file: "src/pages/Orders.tsx",
        line: 1,
        rule: "chart-floor",
        message: "This page draws 1 Metabase chart, under 2.",
      },
    ]);
  });

  it("holds a monitor to three charts", () => {
    const charts = [chart("Trend", "line"), chart("Mix", "bar")].join("\n");
    expect([
      checkApp(sources({ [APP]: charts }), "monitor", null),
      checkApp(sources({ [APP]: `${charts}\n${chart("Share", "row")}` }), "monitor", null),
    ]).toEqual([
      [
        {
          file: "BRIEF.md",
          line: 1,
          rule: "signature",
          message: "A monitor without its signature: 2 charts, under the 3 a monitor shows.",
        },
      ],
      [],
    ]);
  });

  it("holds an internal app to the System's record drawn on a page and an action, its charts optional", () => {
    const system = systemOf(
      [
        "System:",
        "  Components:",
        "    - RequestSlip (record): the request as its slip; loading; the item decided on",
        "    - QueueRow: picked; the queue",
      ].join("\n"),
    );
    const list = "const Queue = () => <ul>{rows.map((row) => <QueueRow row={row} />)}</ul>;";
    const record = [
      "const { execute } = useAction(approve);",
      "const Detail = () => <RequestSlip request={request} />;",
    ].join("\n");
    expect([
      checkApp(sources({ [APP]: list }), "desk", system),
      checkApp(sources({ [APP]: `${list}\n${record}` }), "desk", system),
    ]).toEqual([
      [
        {
          file: "BRIEF.md",
          line: 1,
          rule: "signature",
          message:
            "A desk without its signature: no record: a component BRIEF.md's System marks `(record)`, drawn on a page; no action: `useAction` run from a button (`data-app-actions`).",
        },
      ],
      [],
    ]);
  });
});

describe("checkSystem", () => {
  const SYSTEM = [
    "System:",
    "  Intent: a quiet ledger a buyer trusts at a glance.",
    "  Type: the look's sans; 28 title, 14 body and table, 12 labels.",
    "  Space: 4px step; 16 inside a pane, 24 between panes.",
    "  Shape: 8px radii; hairline borders, no shadow; a 1440px page.",
    "  Components:",
    "    - RequestSlip (record): pending, decided; loading; the request as the slip it came on",
    "    - DecisionBar: one primary, one neutral; pending, done, failed; the approve or reject",
  ].join("\n");
  const CODE = sources({
    "src/components/RequestSlip.tsx": "export function RequestSlip() { return null; }",
    "src/components/DecisionBar.tsx": "export function DecisionBar() { return null; }",
    "src/components/Chip.tsx": "export const Chip = () => null;",
    [APP]: "export const App = () => <><RequestSlip /><DecisionBar /></>;",
  });

  it("reads the section's lines and its components, the record's marked", () => {
    expect(systemOf(`# Brief\n${SYSTEM}\nWaivers: none`)).toEqual({
      line: 2,
      length: 8,
      labels: ["Intent", "Type", "Space", "Shape", "Components"],
      components: [
        { name: "RequestSlip", record: true, line: 8 },
        { name: "DecisionBar", record: false, line: 9 },
      ],
    });
  });

  it("flags a component src/components/ exports that the System doesn't name", () => {
    expect(checkSystem(systemOf(SYSTEM), CODE)).toEqual([
      {
        file: "src/components/Chip.tsx",
        line: 1,
        rule: "system",
        message: "`Chip` is a component the System doesn't name.",
      },
    ]);
  });

  it("flags a missing line, no components, and a component defined nowhere or drawn nowhere", () => {
    const thin = systemOf(["System:", "  Intent: calm.", "  Components:"].join("\n"));
    const undrawn = sources({
      "src/components/RequestSlip.tsx": "export function RequestSlip() { return null; }",
    });
    expect([
      checkSystem(thin, CODE).map((finding) => finding.message),
      checkSystem(systemOf(SYSTEM), undrawn).map((finding) => finding.message),
    ]).toEqual([
      [
        'The System has no "Type:" line.',
        'The System has no "Space:" line.',
        'The System has no "Shape:" line.',
        "The System names no component: one `- Name: variants; states; why` each.",
        "`RequestSlip` is a component the System doesn't name.",
        "`DecisionBar` is a component the System doesn't name.",
        "`Chip` is a component the System doesn't name.",
      ],
      [
        "`RequestSlip` is named in the System but no page draws it.",
        "`DecisionBar` is named in the System but defined nowhere in src/.",
      ],
    ]);
  });

  it("flags a System past one screenful", () => {
    const long = [SYSTEM, ...Array.from({ length: 30 }, (_, index) => `    - Part${index}: x`)];
    expect(
      checkSystem(systemOf(long.join("\n")), CODE).map((finding) => finding.message),
    ).toContain("The System runs 38 lines, over 30.");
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
    "System:",
    "  Intent: a quiet desk.",
    "  Components:",
    "    - QueueRow: picked; the queue",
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
    "  1. <TroubleList> of stores out of stock, the prep-time chart beside it, every store below.",
    "  2. A status table of every store, with a drill panel on the right.",
    "Pick: 1, because the few stores in trouble should be read first.",
    "Mirror test: the flag action and the out-of-stock threshold come from this request.",
    "Signature: the trouble list, worst store first.",
    ...PALETTES,
    "Roll: P2",
    "Look: Ink, the rolled P2: night managers at a dim desk, so dark; Restrained; accent #4dabf7, the sky over the stores; second #FFA94D",
    "System:",
    "  Intent: a calm night desk where the stores in trouble stand out.",
    "  Type: the look's grotesk; 28 title, 14 body and table, 12 labels.",
    "  Space: 4px step; 16 inside a region, 48 between sections.",
    "  Shape: 12px radii; a soft shadow, no borders; a 1280px page.",
    "  Components:",
    "    - TroubleList: worst first; loading, empty; the stores to read first",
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
      `FAIL brief BRIEF.md:1 No "System:" line. ${FIX}`,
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

describe("checkDashboardAction", () => {
  const MONITOR = [
    "Request: make me a data app from this database",
    "Ideas: B, the monitor, with Approve on its pending claims.",
    "  A. Desk: the 72 pending claims, approved in one place.",
    "  B. Monitor: spend and the claims that lag.",
    "  C. Long read: a year of claims.",
    "Playbook: monitor",
  ].join("\n");
  const ACTION = 'export const approveClaim = defineAction({ entityId: "a", kind: "row/update" });';
  const CHART_PAGE = sources({ "src/App.tsx": "<StaticQuestion card={card} />" });

  it("fails a monitor built from three ideas that runs no action", () => {
    expect(checkDashboardAction(MONITOR, null, CHART_PAGE)).toEqual([
      {
        file: "BRIEF.md",
        line: 6,
        rule: "dashboard-action",
        message:
          "A monitor built from three ideas runs no action: the data has rows people decide on, and no page calls `useAction`.",
      },
    ]);
  });

  it("fails a monitor of a named job whose app defines an action it never runs", () => {
    const named = "Ideas: none\nPlaybook: monitor";
    expect(
      checkDashboardAction(named, ACTION, CHART_PAGE).map((finding) => finding.message),
    ).toEqual(["A monitor whose app defines an action runs none: no page calls `useAction`."]);
  });

  it("passes a monitor that runs an action, and one of a named job with no action", () => {
    const runs = sources({ "src/App.tsx": "const { execute } = useAction(approveClaim);" });
    expect([
      ...checkDashboardAction(MONITOR, ACTION, runs),
      ...checkDashboardAction("Ideas: none\nPlaybook: monitor", null, CHART_PAGE),
    ]).toEqual([]);
  });
});

describe("checkManifest", () => {
  it("places the parser's error at its line and column", () => {
    const error = [
      "Could not parse /repo/data_apps/boba-ops/data_app.yaml: bad indentation of a mapping entry (5:64)",
      "",
      " 5 |  ... t a glance for an area ops lead: revenue, orders, margin and",
    ].join("\n");
    expect(checkManifest(error).map(formatFinding)).toEqual([
      "FAIL manifest data_app.yaml:5 The manifest doesn't parse, so `npm run dev` serves nothing: bad indentation of a mapping entry at column 64. Fix: quote the value or use a `>-` block; a colon followed by a space inside a plain value ends it.",
    ]);
  });

  it("passes a manifest that parses, and reports an unplaced error on its first line", () => {
    expect([
      ...checkManifest(null),
      ...checkManifest('data_app.yaml: "slug" must be a string'),
    ]).toEqual([
      {
        file: "data_app.yaml",
        line: 1,
        rule: "manifest",
        message: 'data_app.yaml: "slug" must be a string.',
      },
    ]);
  });
});
