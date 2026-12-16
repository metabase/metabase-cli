import { describe, expect, it } from "vitest";

import {
  briefPlaybook,
  checkActions,
  checkApp,
  checkBrief,
  checkChartRepeat,
  checkCss,
  checkManifest,
  checkSource,
  formatFinding,
  isTemplatePart,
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
  it("passes a dashboard page with two Metabase charts, and holds a read, a tool or an app of no kind to none", () => {
    const tool = [
      "const { execute } = useAction(approve);",
      "export const App = () => <button onClick={() => execute({ id })}>Approve</button>;",
    ].join("\n");
    const twoCharts = `${chart("Trend", "line")}\n${chart("Mix", "bar")}`;
    const table = chart("Orders", "table");
    expect([
      ...checkApp(sources({ [APP]: twoCharts }), "monitor"),
      ...checkApp(sources({ [APP]: table }), "story-cards"),
      ...checkApp(sources({ [APP]: table }), "long-read"),
      ...checkApp(sources({ [APP]: tool }), "desk"),
      ...checkApp(sources({ [APP]: table }), null),
    ]).toEqual([]);
  });

  it("counts tables, scalars and lists as no chart", () => {
    const page = [chart("Orders", "table"), chart("Total", "scalar"), chart("Trend", "line")];
    expect(checkApp(sources({ [APP]: page.join("\n") }), "monitor")).toEqual([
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
    expect(checkApp(app, "monitor").map((finding) => finding.file)).toEqual([
      "src/pages/Orders.tsx",
    ]);
  });

  it("counts the charts a page draws through the template's Chart, its specs imported by the source alias", () => {
    const app = sources({
      "src/queries.ts": [
        'export const trend = { query, visualization: "line" };',
        'export const mix = { query, visualization: "bar" };',
      ].join("\n"),
      "src/specs/index.ts": 'export { trend, mix } from "../queries";',
      "src/trend.ts": 'export const weekly = { query, visualization: "line" };',
      "src/components/app/chart-card.tsx":
        "export const Chart = ({ card }) => <StaticQuestion card={card} height={240} />;",
      "src/pages/Sales.tsx": [
        'import { Chart } from "@/components/app";',
        'import { trend, mix } from "@/specs";',
        "export const Sales = () => <><Chart card={trend} /><Chart card={mix} /></>;",
      ].join("\n"),
      "src/pages/Orders.tsx": [
        'import { Chart } from "@/components/app";',
        'import { weekly } from "@/trend";',
        "export const Orders = () => <Chart card={weekly} />;",
      ].join("\n"),
    });
    expect(checkApp(app, "monitor").map((finding) => [finding.file, finding.message])).toEqual([
      ["src/pages/Orders.tsx", "This page draws 1 Metabase chart, under 2."],
    ]);
  });

  it("holds an internal tool to an action and a form-led tool to its form, their charts optional", () => {
    const list = "const Queue = () => <ul>{rows.map((row) => <QueueRow row={row} />)}</ul>;";
    const acts = [
      "const { execute } = useAction(approve);",
      "const Decide = () => <button onClick={() => execute({ id })}>Approve</button>;",
    ].join("\n");
    expect([
      checkApp(sources({ [APP]: list }), "desk").map(at),
      checkApp(sources({ [APP]: `${list}\n${acts}` }), "desk"),
      checkApp(sources({ [APP]: `${list}\n${acts}` }), "form-tool").map(at),
    ]).toEqual([
      ["1 tool-action A desk people act in, with no `useAction` run from a button or a form."],
      [],
      ["1 tool-action A form-tool people act in, with no `<form>` the entry is saved from."],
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
  const FILLED = [
    "# Brief",
    "",
    "Request: A live ops panel for area managers, with a flag for follow-up.",
    "Playbook: monitor",
    "Job: area managers check their stores for trouble each morning and flag one.",
    "Idea: a night shift's handover: the <TroubleList> of stores out of stock reads first, each with its flag.",
    "Look: Metabase, accent #509ee3: the flag button and the trouble list's picked store.",
    "Tell the user: Built a Monitor: managers need the stores in trouble first, with a flag on each.",
  ].join("\n");

  it("passes a filled brief that names its playbook, or none, and the look", () => {
    expect([
      ...checkBrief(FILLED, LOOK),
      ...checkBrief(FILLED.replace("Playbook: monitor", "Playbook: none"), LOOK),
    ]).toEqual([]);
  });

  it("reports a missing brief", () => {
    expect(checkBrief(null, LOOK).map(at)).toEqual(["1 brief BRIEF.md is missing."]);
  });

  it("flags placeholders, missing lines, a playbook the eval can't read and another look", () => {
    const brief = [
      "# Brief",
      "Request: <the user's request, in one line>",
      "Playbook: monitor, because it watches stores",
      "Look: Ember, because it is warm.",
    ].join("\n");
    expect(checkBrief(brief, LOOK).map(at)).toEqual([
      '1 brief No "Job:" line.',
      '1 brief No "Idea:" line.',
      '1 brief No "Tell the user:" line.',
      "2 brief An unfilled placeholder: <the user's request, in one line>.",
      "3 brief The Playbook line isn't exactly one of desk, monitor, board, form-tool, story-cards, deck, long-read, none.",
      '4 brief The Look line doesn\'t name "Metabase", the look in src/look.ts.',
      "4 brief The Look line doesn't give the accent #509EE3, the one in src/look.ts.",
    ]);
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

describe("checkChartRepeat", () => {
  const charts = [
    'const a = { visualization: "line" };',
    'const b = { visualization: "line" };',
    'const c = { visualization: narrow ? "row" : "bar" };',
    'const d = { visualization: "bar" };',
  ].join("\n");
  const repeats = (brief: string) => checkChartRepeat(brief, new Map([[APP, charts]]), "long-read");

  it("flags a chart type drawn a second time, by the type it takes at full width", () => {
    expect(repeats("Playbook: long-read")).toEqual([
      {
        file: APP,
        line: 2,
        rule: "chart-repeat",
        message:
          "A second line chart (the first at src/App.tsx:1), and no line of BRIEF.md says why.",
      },
      {
        file: APP,
        line: 4,
        rule: "chart-repeat",
        message:
          "A second bar chart (the first at src/App.tsx:3), and no line of BRIEF.md says why.",
      },
    ]);
  });

  it("passes a repeat that a line of BRIEF.md names and gives its reason", () => {
    const brief = [
      "Playbook: long-read",
      "- Prices: two trend lines because each store's price moved on its own",
      "- Sizes: bars again because both are counts of a few levels",
    ].join("\n");
    expect(repeats(brief)).toEqual([]);
  });

  it("holds only a long read", () => {
    expect(checkChartRepeat("Playbook: monitor", new Map([[APP, charts]]), "monitor")).toEqual([]);
  });
});
