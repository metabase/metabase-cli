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
  isTemplatePart,
  systemOf,
} from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";
import type { Finding } from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";

const APP = "src/App.tsx";
const CSS = "src/app.module.css";

function at({ line, rule, message }: Finding): string {
  return `${line} ${rule} ${message}`;
}

const sources = (entries: Record<string, string>) => new Map(Object.entries(entries));

describe("checkSource", () => {
  it("flags a color literal outside the look's files, and allows it inside them", () => {
    const code = 'const style = { color: "#B0263E", background: "rgb(0, 0, 0)" };';
    expect([checkSource(APP, code).map(at), checkSource("src/look.ts", code)]).toEqual([
      [
        '1 color-literal A color literal outside the look: "#B0263E".',
        '1 color-literal A color literal outside the look: "rgb(0, 0, 0)".',
      ],
      [],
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
    expect(checkSource(APP, code).map(at)).toEqual([
      "3 raw-id Shows a raw id: row.store_id.",
      "4 raw-id Shows a raw id: row.customerId.",
      '5 raw-id Shows a raw id: "store_12".',
    ]);
  });

  it("flags a pie at every width, not one that draws as a row on a phone", () => {
    const code = [
      'const fixed = { query, visualization: "pie", visualizationSettings: { "pie.metric": "count" } };',
      'const switched = { query, visualization: narrow ? "row" : "pie", visualizationSettings: settings };',
    ].join("\n");
    expect(checkSource(APP, code).map(at)).toEqual([
      "1 pie-phone A pie at every width: on a phone its legend loses the names.",
    ]);
  });
});

describe("arbitrary-value", () => {
  it("flags each class in a page file that takes an arbitrary value or property, with its fix, and leaves a part of the app's own its exact geometry", () => {
    const code = [
      "export const A = () => (",
      '  <div className="w-[340px] gap-region md:grid-cols-[1fr_2fr]">',
      "    <p className={`text-[13px] ${tone}`}>x</p>",
      '    <span className={cn("[mask-type:luminance]", "hover:bg-[var(--x)]")} />',
      "  </div>",
      ");",
    ].join("\n");
    const findings = checkSource(APP, code);
    expect({
      found: findings.map(at),
      formatted: formatFinding(findings[0]),
      ownPart: checkSource("src/components/Cup.tsx", code),
    }).toEqual({
      found: [
        '2 arbitrary-value A Tailwind arbitrary value: "w-[340px]".',
        '2 arbitrary-value A Tailwind arbitrary value: "md:grid-cols-[1fr_2fr]".',
        '3 arbitrary-value A Tailwind arbitrary value: "text-[13px]".',
        '4 arbitrary-value A Tailwind arbitrary value: "[mask-type:luminance]".',
        '4 arbitrary-value A Tailwind arbitrary value: "hover:bg-[var(--x)]".',
      ],
      formatted:
        'FAIL arbitrary-value src/App.tsx:2 A Tailwind arbitrary value: "w-[340px]". Fix: use the scales in src/index.css (`text-label`, `gap-region`), or move the exact geometry into a part of your own in src/components/.',
      ownPart: [],
    });
  });

  it("passes ordinary strings with brackets, arbitrary variants on a scale's class, and page text", () => {
    const code = [
      'const note = "rows[0] of [draft] items, see https://example.com/a[1]";',
      'const pane = "data-[state=open]:bg-surface in-data-[elevation=hairline]:ring-1";',
      "export const A = () => <p className={pane}>Items [3] cost w-[340px]</p>;",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([]);
  });
});

describe("isTemplatePart", () => {
  it("names the primitives, the data-app components and the theme bridge, not the app's own files", () => {
    expect(
      [
        "src/components/ui/button.tsx",
        "src/components/app/shell.tsx",
        "src/index.css",
        "src/components/DecisionBar.tsx",
        "src/App.tsx",
        "src/app.module.css",
      ].map(isTemplatePart),
    ).toEqual([true, true, true, false, false, false]);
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
    expect(checkSource(APP, code).map(at)).toEqual([
      "3 state-button A <Button> painted in a state's color.",
      "4 state-button A <button> painted in a state's color.",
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
    expect(checkCss(CSS, css).map(at)).toEqual([
      "1 state-button `.rowActions .button[data-tone]` paints a button in a state's color.",
      "4 state-button `.approve` paints a button in a state's color.",
    ]);
  });
});

describe("checkCss", () => {
  it("flags a color literal, not one in a comment", () => {
    const css = ["/* #123456 in a comment is fine */", ".page {", "  color: #fff;", "}"].join("\n");
    expect(checkCss(CSS, css).map(at)).toEqual([
      "3 color-literal A color literal outside the look.",
    ]);
  });
});

describe("checkActions", () => {
  const ACTIONS = [
    'import { defineAction } from "@metabase/embedding-sdk-react/data-app";',
    'export const approveRequest = defineAction({ entityId: "a", kind: "row/update", table: requests });',
    'export const flagStore = defineAction({ entityId: "b", kind: "row/create", table: flags });',
  ].join("\n");

  it("passes actions run from the page by whatever name their execute takes, and an app with no actions", () => {
    const page = [
      "const { execute, isExecuting } = useAction(approveRequest);",
      "const flag = useAction(flagStore);",
      'async function onApprove() { await execute({ id, status: "approved" }); }',
      "const onFlag = () => flag.execute({ store_id });",
    ].join("\n");
    const empty = 'import { defineAction } from "@metabase/embedding-sdk-react/data-app";\n';
    expect([
      ...checkActions(ACTIONS, sources({ [APP]: page })),
      ...checkActions(null, new Map()),
      ...checkActions(empty, new Map()),
    ]).toEqual([]);
  });

  it("fails an action no page reaches and a hook whose execute is never called", () => {
    const page = [
      "",
      "const { execute: approve, error } = useAction(approveRequest);",
      "return <p>{String(error)}</p>;",
    ].join("\n");
    expect(checkActions(ACTIONS, sources({ [APP]: page }))).toEqual([
      {
        file: APP,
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

describe("checkApp", () => {
  it("passes a page with two Metabase charts, a story with none, and a tool without a playbook that runs an action", () => {
    const tool = [
      "const { execute } = useAction(approve);",
      "export const App = () => <button onClick={() => execute({ id })}>Approve</button>;",
    ].join("\n");
    const twoCharts = `${chart("Trend", "line")}\n${chart("Mix", "bar")}`;
    expect([
      ...checkApp(sources({ [APP]: twoCharts }), null, null),
      ...checkApp(sources({ [APP]: chart("Trend", "table") }), "story-cards", null),
      ...checkApp(sources({ [APP]: tool }), null, null),
    ]).toEqual([]);
  });

  it("counts tables, scalars and lists as no chart", () => {
    const page = [chart("Orders", "table"), chart("Total", "scalar"), chart("Trend", "line")];
    expect(checkApp(sources({ [APP]: page.join("\n") }), "monitor", null)).toEqual([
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
    expect(checkApp(app, null, null).map((finding) => finding.file)).toEqual([
      "src/pages/Orders.tsx",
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
      checkApp(sources({ [APP]: list }), "desk", system).map(at),
      checkApp(sources({ [APP]: `${list}\n${record}` }), "desk", system),
    ]).toEqual([
      [
        "1 signature A desk without its signature: no record: a component BRIEF.md's System marks `(record)`, drawn on a page; no action: `useAction` run from a button (`data-app-actions`).",
      ],
      [],
    ]);
  });
});

const messagesOf = (findings: Finding[]) => findings.map((finding) => finding.message);

describe("checkSystem", () => {
  const TREE = "AppShell › DeskPanes(QueueList, RecordPane, DecisionBar)";
  const SYSTEM = [
    "System:",
    "  Intent: a quiet ledger a buyer trusts at a glance.",
    `  Tree: ${TREE}`,
    "  Components:",
    "    - RecordPane (record): pending, decided; loading; the request as the slip it came on",
    "    - DecisionBar: one primary, one neutral; pending, done, failed; the approve or reject",
  ].join("\n");
  const CODE = sources({
    "src/components/app/shell.tsx": "export function AppShell() { return null; }",
    "src/components/app/desk.tsx": [
      "export function RecordPane() { return null; }",
      "export function DeskPanes() { return <QueueList />; }",
      "export function QueueList() { return null; }",
    ].join("\n"),
    "src/components/ui/button.tsx": "export function Button() { return null; }",
    "src/components/DecisionBar.tsx": "export function DecisionBar() { return <Button />; }",
    "src/components/Chip.tsx": "export const Chip = () => null;",
    [APP]: "export const App = () => <AppShell><RecordPane /><DecisionBar /></AppShell>;",
  });

  it("flags a component the app's own src/components/ exports that the System doesn't name, not the template's parts", () => {
    expect(checkSystem(systemOf(SYSTEM), CODE)).toEqual([
      {
        file: "src/components/Chip.tsx",
        line: 1,
        rule: "system",
        message: "`Chip` is a component the System doesn't name.",
      },
    ]);
  });

  it("flags a missing line, no components, a System past a screenful, and a component defined or drawn nowhere", () => {
    const thin = systemOf(["System:", "  Intent: calm.", "  Components:"].join("\n"));
    const long = [SYSTEM, ...Array.from({ length: 30 }, (_, index) => `    - Part${index}: x`)];
    const undrawn = sources({
      "src/components/app/desk.tsx": "export function RecordPane() { return null; }",
    });
    expect([
      messagesOf(checkSystem(thin, CODE)),
      messagesOf(checkSystem(systemOf(long.join("\n")), CODE))[0],
      messagesOf(checkSystem(systemOf(SYSTEM), undrawn)),
    ]).toEqual([
      [
        'The System has no "Tree:" line.',
        "The System names no component: one `- Name: variants and states; why` each.",
        "`DecisionBar` is a component the System doesn't name.",
        "`Chip` is a component the System doesn't name.",
      ],
      "The System runs 36 lines, over 30.",
      [
        "The Tree names no component a page draws: `AppShell`, `DeskPanes`, `QueueList`, `RecordPane`, `DecisionBar`.",
        "`RecordPane` is named in the System but no page draws it.",
        "`DecisionBar` is named in the System but defined nowhere in src/.",
      ],
    ]);
  });

  it("flags a Tree that names no component, or only one the template's parts draw, on its line", () => {
    const withTree = (tree: string) => systemOf(SYSTEM.replace(TREE, tree));
    expect([
      checkSystem(withTree("a list beside the record"), CODE).map(at)[0],
      checkSystem(withTree("QueueList"), CODE).map(at)[0],
    ]).toEqual([
      "3 system The Tree names no component: write the page as a tree of the parts it draws.",
      "3 system The Tree names no component a page draws: `QueueList`.",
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

describe("checkBrief", () => {
  const LOOK = { name: "Metabase", accent: "#509EE3" };
  const NO_IDEAS = "Ideas: none, the request names its job.";
  const FILLED = [
    "# Brief",
    "",
    "Request: A live ops panel for area managers, with a flag for follow-up.",
    NO_IDEAS,
    "Playbook: monitor",
    "Job: managers check the stores for trouble each morning and flag one.",
    "Compositions:",
    "  1. <TroubleList> of stores out of stock, the prep-time chart beside it, every store below.",
    "  2. A status table of every store, with a drill panel on the right.",
    "Pick: 1, because the few stores in trouble should be read first.",
    "Mirror test: the flag action and the out-of-stock threshold come from this request.",
    "Signature: the trouble list, worst store first.",
    "Look: Metabase, accent #509ee3: the flag button and the trouble list's picked store.",
    "System:",
    "  Intent: a calm night desk where the stores in trouble stand out.",
    "  Tree: AppShell › PageHeader › Section(pair: TroubleList, ChartCard)",
    "  Components:",
    "    - TroubleList: worst first; loading, empty; the stores to read first",
    "Waivers: none",
    "Tell the user: Built a Monitor: managers need the stores in trouble first, with a flag on each.",
  ].join("\n");

  it("passes a filled brief that names its playbook, or none, two compositions and the look", () => {
    expect([
      ...checkBrief(FILLED, LOOK),
      ...checkBrief(FILLED.replace("Playbook: monitor", "Playbook: none"), LOOK),
    ]).toEqual([]);
  });

  it("asks for three ideas unless the request names its job, and reports a missing brief", () => {
    const two = FILLED.replace(NO_IDEAS, "Ideas: A, the desk.\n  A. A desk.\n  B. A story.");
    expect([checkBrief(two, LOOK).map(at), checkBrief(null, LOOK).map(at)]).toEqual([
      [
        '4 brief 2 of 3 ideas: write one of each kind, or "Ideas: none" for a request that names its job.',
      ],
      ["1 brief BRIEF.md is missing."],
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
    expect(checkBrief(brief, LOOK).map(at)).toEqual([
      '1 brief No "Ideas:" line.',
      '1 brief No "Job:" line.',
      '1 brief No "Mirror test:" line.',
      '1 brief No "Signature:" line.',
      '1 brief No "System:" line.',
      '1 brief No "Waivers:" line.',
      '1 brief No "Tell the user:" line.',
      "2 brief An unfilled placeholder: <the user's request, in one line>.",
      "3 brief The Playbook line isn't exactly one of desk, monitor, board, form-tool, story-cards, deck, long-read, none.",
      "4 brief 1 composition: sketch two or three.",
      '7 brief The Look line doesn\'t name "Metabase", the look in src/look.ts.',
      "7 brief The Look line doesn't give the accent #509EE3, the one in src/look.ts.",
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
  const NAMED = "Ideas: none\nPlaybook: monitor";
  const ACTION = 'export const approveClaim = defineAction({ entityId: "a", kind: "row/update" });';
  const CHARTS = sources({ [APP]: "<StaticQuestion card={card} />" });
  const RUNS = sources({ [APP]: "const { execute } = useAction(approveClaim);" });

  it("fails a monitor built from three ideas, or one whose app defines an action, that runs none", () => {
    expect([
      ...checkDashboardAction(MONITOR, null, CHARTS),
      ...checkDashboardAction(NAMED, ACTION, CHARTS),
    ]).toEqual([
      {
        file: "BRIEF.md",
        line: 6,
        rule: "dashboard-action",
        message:
          "A monitor built from three ideas runs no action: the data has rows people decide on, and no page calls `useAction`.",
      },
      {
        file: "BRIEF.md",
        line: 2,
        rule: "dashboard-action",
        message: "A monitor whose app defines an action runs none: no page calls `useAction`.",
      },
    ]);
  });

  it("passes a monitor that runs an action, and one of a named job with no action", () => {
    expect([
      ...checkDashboardAction(MONITOR, ACTION, RUNS),
      ...checkDashboardAction(NAMED, null, CHARTS),
    ]).toEqual([]);
  });
});

describe("checkManifest", () => {
  it("places the parser's error at its line and column, an unplaced one on line 1, and passes a manifest that parses", () => {
    const placed = [
      "Could not parse /repo/data_apps/boba-ops/data_app.yaml: bad indentation of a mapping entry (5:64)",
      "",
      " 5 |  ... t a glance for an area ops lead: revenue, orders, margin and",
    ].join("\n");
    expect([
      ...checkManifest(placed),
      ...checkManifest('data_app.yaml: "slug" must be a string'),
      ...checkManifest(null),
    ]).toEqual([
      {
        file: "data_app.yaml",
        line: 5,
        rule: "manifest",
        message:
          "The manifest doesn't parse, so `npm run dev` serves nothing: bad indentation of a mapping entry at column 64.",
      },
      {
        file: "data_app.yaml",
        line: 1,
        rule: "manifest",
        message: 'data_app.yaml: "slug" must be a string.',
      },
    ]);
  });
});
