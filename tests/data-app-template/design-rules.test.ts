import { describe, expect, it } from "vitest";

import {
  briefPlaybook,
  checkActions,
  checkApp,
  checkBrief,
  checkCss,
  checkManifest,
  checkSource,
  formatFinding,
  checkMergerImport,
  isTemplatePart,
} from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";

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
});

describe("arbitrary-value", () => {
  it("leaves a part of the app's own its exact geometry", () => {
    const code =
      'export const Cup = () => <div className="h-[18rem] grid-rows-[repeat(6,1fr)]" />;';
    expect(checkSource("src/components/Cup.tsx", code)).toEqual([]);
  });

  it("flags each class that takes an arbitrary value or property, in a string or a template", () => {
    const code = [
      "export const A = () => (",
      '  <div className="w-[340px] gap-region md:grid-cols-[1fr_2fr]">',
      "    <p className={`text-[13px] ${tone}`}>x</p>",
      '    <span className={cn("[mask-type:luminance]", "hover:bg-[var(--x)]")} />',
      "  </div>",
      ");",
    ].join("\n");
    const findings = checkSource(APP, code);
    expect(findings.map(({ line, rule, message }) => ({ line, rule, message }))).toEqual([
      { line: 2, rule: "arbitrary-value", message: 'A Tailwind arbitrary value: "w-[340px]".' },
      {
        line: 2,
        rule: "arbitrary-value",
        message: 'A Tailwind arbitrary value: "md:grid-cols-[1fr_2fr]".',
      },
      { line: 3, rule: "arbitrary-value", message: 'A Tailwind arbitrary value: "text-[13px]".' },
      {
        line: 4,
        rule: "arbitrary-value",
        message: 'A Tailwind arbitrary value: "[mask-type:luminance]".',
      },
      {
        line: 4,
        rule: "arbitrary-value",
        message: 'A Tailwind arbitrary value: "hover:bg-[var(--x)]".',
      },
    ]);
    expect(formatFinding(findings[0])).toBe(
      'FAIL arbitrary-value src/App.tsx:2 A Tailwind arbitrary value: "w-[340px]". Fix: use the scales in src/index.css (`text-label`, `gap-region`), or move the exact geometry into a part of your own in src/components/.',
    );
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

describe("checkMergerImport", () => {
  it("flags a component importing cn from its package", () => {
    const text = 'import { useState } from "react";\nimport { cn } from "cn";\n';
    expect(checkMergerImport("src/components/Lane.tsx", text)).toEqual([
      {
        file: "src/components/Lane.tsx",
        line: 2,
        rule: "direct-cn",
        message: '`cn` imported from its package: import { cn } from "cn";',
      },
    ]);
  });

  it("leaves the module that configures the merger, and an import from it", () => {
    expect([
      checkMergerImport("src/lib/utils.ts", 'import { createCn } from "cn/engine";\n'),
      checkMergerImport("src/components/Lane.tsx", 'import { cn } from "@/lib/utils";\n'),
    ]).toEqual([[], []]);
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
    expect([checkApp(app, null), checkApp(story, "story-cards")]).toEqual([[], []]);
  });

  it("holds a tool without a playbook to no chart count once it runs an action", () => {
    const tool = [
      "const { execute } = useAction(approve);",
      "export const App = () => <button onClick={() => execute({ id })}>Approve</button>;",
    ].join("\n");
    expect(checkApp(sources({ [APP]: tool }), null)).toEqual([]);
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

  it("holds a monitor to the chart floor alone, how many more charts being its layout's", () => {
    expect([
      checkApp(sources({ [APP]: chart("Trend", "line") }), "monitor"),
      checkApp(
        sources({ [APP]: [chart("Trend", "line"), chart("Mix", "bar")].join("\n") }),
        "monitor",
      ),
    ]).toEqual([
      [
        {
          file: APP,
          line: 1,
          rule: "chart-floor",
          message: "This page draws 1 Metabase chart, under 2.",
        },
      ],
      [],
    ]);
  });

  it("holds an internal tool to an action and a form-led tool to its form, their charts optional", () => {
    const list = "const Queue = () => <ul>{rows.map((row) => <QueueRow row={row} />)}</ul>;";
    const acts = [
      "const { execute } = useAction(approve);",
      "const Decide = () => <button onClick={() => execute({ id })}>Approve</button>;",
    ].join("\n");
    expect([
      checkApp(sources({ [APP]: list }), "desk"),
      checkApp(sources({ [APP]: `${list}\n${acts}` }), "desk"),
      checkApp(sources({ [APP]: `${list}\n${acts}` }), "form-tool"),
    ]).toEqual([
      [
        {
          file: "BRIEF.md",
          line: 1,
          rule: "tool-action",
          message: "A desk people act in, with no `useAction` run from a button or a form.",
        },
      ],
      [],
      [
        {
          file: "BRIEF.md",
          line: 1,
          rule: "tool-action",
          message: "A form-tool people act in, with no `<form>` the entry is saved from.",
        },
      ],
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
  it("flags color literals and fixed layout widths", () => {
    const css = [
      "/* #123456 in a comment is fine */",
      ".page {",
      "  width: 1200px;",
      "  max-width: 960px;",
      "  color: #fff;",
      "  grid-template-columns: 400px minmax(0, 1fr);",
      "}",
      ".grid {",
      "  grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));",
      "  width: 248px;",
      "}",
      "@media (min-width: 900px) {",
      "}",
    ].join("\n");
    expect(checkCss(CSS, css)).toEqual([
      { file: CSS, line: 3, rule: "fixed-width", message: "width: 1200px." },
      { file: CSS, line: 5, rule: "color-literal", message: "A color literal outside the look." },
      { file: CSS, line: 6, rule: "fixed-width", message: "A 400px grid column." },
    ]);
  });
});

const METABASE_LOOK = { name: "Metabase", accent: "#509EE3" };

describe("checkBrief", () => {
  const LOOK = METABASE_LOOK;
  const FIX =
    "Fix: run `npm run brief -- --playbook <name> --instance <the instance's look>` to start BRIEF.md and write src/look.ts (data-app-ui, references/visual-design.md, section 2), then fill in every line of BRIEF.md.";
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

  it("passes a filled brief that names its playbook and the look", () => {
    expect(checkBrief(FILLED, LOOK)).toEqual([]);
  });

  it("passes a brief that builds without a playbook", () => {
    expect(checkBrief(FILLED.replace("Playbook: monitor", "Playbook: none"), LOOK)).toEqual([]);
  });

  it("reports a missing brief", () => {
    expect(checkBrief(null, LOOK)).toEqual([
      { file: "BRIEF.md", line: 1, rule: "brief", message: "BRIEF.md is missing." },
    ]);
  });

  it("flags placeholders, missing lines, a playbook the eval can't read and another look", () => {
    const brief = [
      "# Brief",
      "Request: <the user's request, in one line>",
      "Playbook: monitor, because it watches stores",
      "Look: Ember, because it is warm.",
    ].join("\n");
    expect(checkBrief(brief, LOOK).map(formatFinding)).toEqual([
      `FAIL brief BRIEF.md:1 No "Job:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Idea:" line. ${FIX}`,
      `FAIL brief BRIEF.md:1 No "Tell the user:" line. ${FIX}`,
      `FAIL brief BRIEF.md:2 An unfilled placeholder: <the user's request, in one line>. ${FIX}`,
      `FAIL brief BRIEF.md:3 The Playbook line isn't exactly one of desk, monitor, board, form-tool, story-cards, deck, long-read, none. ${FIX}`,
      `FAIL brief BRIEF.md:4 The Look line doesn't name "Metabase", the look in src/look.ts. ${FIX}`,
      `FAIL brief BRIEF.md:4 The Look line doesn't give the accent #509EE3, the one in src/look.ts. ${FIX}`,
    ]);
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
