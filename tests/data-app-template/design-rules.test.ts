import { describe, expect, it } from "vitest";

import {
  briefPlaybook,
  checkApp,
  checkSource,
  checkTool,
  formatFinding,
} from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";
import type { Finding } from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";

const APP = "src/App.tsx";

function at({ line, rule, message }: Finding): string {
  return `${line} ${rule} ${message}`;
}

const sources = (entries: Record<string, string>) => new Map(Object.entries(entries));

function panel(children: string[]): string {
  return ["export const A = () => (", "  <div>", ...children, "  </div>", ");"].join("\n");
}

describe("checkSource", () => {
  it("flags an id rendered as a child or a rendered prop, and literal id text", () => {
    const code = panel([
      "    <span>{row.store_id}</span>",
      "    <ListRow title={`Customer ${row.customerId}`} />",
      "    <p>store_12 is late</p>",
    ]);
    expect(checkSource(APP, code).map(at)).toEqual([
      "3 raw-id Shows a raw id: row.store_id.",
      "4 raw-id Shows a raw id: row.customerId.",
      '5 raw-id-text Shows a raw id: "store_12".',
    ]);
  });

  it("passes an id held as a key, a handler's argument, a condition or an option's value", () => {
    const code = [
      "export const A = () => (",
      "  <div key={row.id} onClick={() => open(row.order_id)}>",
      "    {selected === row.store_id && <Chip>Open</Chip>}",
      "    <option value={row.store_id}>{row.store_name}</option>",
      "  </div>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([]);
  });

  it("writes a finding as one FAIL line with its fix", () => {
    const [finding] = checkSource(APP, panel(["    <span>{row.store_id}</span>"]));
    expect(finding === undefined ? null : formatFinding(finding)).toBe(
      "FAIL raw-id src/App.tsx:3 Shows a raw id: row.store_id. Fix: join the entity's name in the query and show that.",
    );
  });

  it("tells the agent to change the source for literal id text, which no query produced", () => {
    const [finding] = checkSource(APP, panel(["    <p>store_12 is late</p>"]));
    expect(finding === undefined ? null : formatFinding(finding)).toBe(
      'FAIL raw-id-text src/App.tsx:3 Shows a raw id: "store_12". Fix: show the name the data gives, never an id written into the source.',
    );
  });

  it("reports literal id text at its own line inside a text that spans lines", () => {
    const code = panel(["    <p>", "      Late stores:", "      store_12", "    </p>"]);
    expect(checkSource(APP, code).map(at)).toEqual(['5 raw-id-text Shows a raw id: "store_12".']);
  });

  it("reports each of two ids in one text", () => {
    const code = panel(["    <p>store_12 and store_13 are late</p>"]);
    expect(checkSource(APP, code).map(at)).toEqual([
      '3 raw-id-text Shows a raw id: "store_12".',
      '3 raw-id-text Shows a raw id: "store_13".',
    ]);
  });

  it("quotes an id access a formatter broke over two lines on one line", () => {
    const code = panel(["    <span>{row", "      .store_id}</span>"]);
    expect(checkSource(APP, code).map(at)).toEqual(["3 raw-id Shows a raw id: row.store_id."]);
  });
});

function chart(name: string, visualization: string): string {
  return [
    `export function ${name}() {`,
    `  const card = useMemo(() => ({ query, visualization: "${visualization}" }), [query]);`,
    "  return <StaticQuestion card={card} height={320} />;",
    "}",
  ].join("\n");
}

function floor(file: string, charts: number): string[] {
  return [file, `This page draws ${charts} Metabase chart${charts === 1 ? "" : "s"}, under 2.`];
}

function found(app: Map<string, string>): string[][] {
  return checkApp(app, "monitor").map((finding) => [finding.file, finding.message]);
}

describe("checkApp", () => {
  it("passes a dashboard page with two Metabase charts, and holds a tool or an app of no kind to none", () => {
    const twoCharts = `${chart("Trend", "line")}\n${chart("Mix", "bar")}`;
    const table = chart("Orders", "table");
    expect([
      ...checkApp(sources({ [APP]: twoCharts }), "monitor"),
      ...checkApp(sources({ [APP]: table }), "desk"),
      ...checkApp(sources({ [APP]: table }), null),
    ]).toEqual([]);
  });

  it("counts one per element, an element drawn per item of a list as two, and the larger branch of a condition", () => {
    const app = sources({
      "src/pages/Sales.tsx": [
        "export default function Sales() {",
        '  const card = useMemo(() => ({ query, visualization: narrow ? "row" : "pie" }), [query]);',
        "  return <StaticQuestion card={card} height={320} />;",
        "}",
      ].join("\n"),
      "src/pages/Stores.tsx": [
        "export default function Stores() {",
        "  return <div>{stores.map((store) => <Chart key={store} result={result} spec={spec} />)}</div>;",
        "}",
      ].join("\n"),
      "src/pages/Mix.tsx": [
        "export default function Mix() {",
        "  return wide ? <Chart result={a} spec={bar} /> : <Chart result={a} spec={row} />;",
        "}",
      ].join("\n"),
    });
    expect(found(app)).toEqual([floor("src/pages/Sales.tsx", 1), floor("src/pages/Mix.tsx", 1)]);
  });

  it("follows the app's own components through relative and aliased imports, and counts no spec left undrawn", () => {
    const app = sources({
      "src/components/Pair.tsx": [
        'import { Chart } from "@/components/app";',
        "export function Pair() {",
        "  return <><Chart result={a} spec={trend} /><Chart result={b} spec={mix} /></>;",
        "}",
      ].join("\n"),
      "src/components/Trend.tsx": chart("Trend", "line"),
      "src/components/index.ts": 'export { Trend } from "./Trend";',
      "src/specs.ts": 'export const weekly = { query, visualization: "line" };',
      "src/pages/Sales.tsx": [
        'import { Pair } from "../components/Pair";',
        "export default function Sales() {",
        "  return <Pair />;",
        "}",
      ].join("\n"),
      "src/pages/Orders/index.tsx": [
        'import { Trend } from "@/components";',
        'import { weekly } from "@/specs";',
        "export default function Orders() {",
        "  return <Trend />;",
        "}",
      ].join("\n"),
      "src/pages/helpers.tsx": "export const label = (name: string) => <b>{name}</b>;",
    });
    expect(found(app)).toEqual([floor("src/pages/Orders/index.tsx", 1)]);
  });

  it("counts no card that spells out only a table or a number, and any card it can't read", () => {
    const app = sources({
      "src/pages/Orders.tsx": [
        "export default function Orders() {",
        '  const card = useMemo(() => ({ query, visualization: "table" }), [query]);',
        '  return <><StaticQuestion card={card} /><StaticQuestion card={{ query, visualization: wide ? "pivot" : "object" }} /></>;',
        "}",
      ].join("\n"),
      "src/pages/Sales.tsx": [
        'const total = (query) => ({ query, visualization: "scalar" });',
        "export default function Sales() {",
        '  return <><Chart result={a} spec={total} /><Chart result={b} spec={(query) => ({ query, visualization: "bar" })} /></>;',
        "}",
      ].join("\n"),
      "src/pages/Trend.tsx": [
        'import { trend } from "@metabase/specs";',
        "export default function Trend() {",
        "  return <><Chart result={a} spec={trend} /><StaticQuestion card={{ query, visualization: TREND }} /></>;",
        "}",
      ].join("\n"),
    });
    expect(found(app)).toEqual([floor("src/pages/Orders.tsx", 0), floor("src/pages/Sales.tsx", 1)]);
  });
});

describe("checkTool", () => {
  const LIST = "const Queue = () => <ul>{rows.map((row) => <QueueRow row={row} />)}</ul>;";
  const ACTS = [
    "const { execute } = useAction(approve);",
    "const Decide = () => <button onClick={() => execute({ id })}>Approve</button>;",
  ].join("\n");
  const FORM = [
    "const { execute } = useAction(propose);",
    "const Entry = () => <form onSubmit={() => execute({ id })}><button>Propose</button></form>;",
  ].join("\n");

  it("holds an internal tool to an action and a form-led tool to its form", () => {
    expect([
      checkTool(sources({ [APP]: LIST }), "desk", null).map(at),
      checkTool(sources({ [APP]: `${LIST}\n${ACTS}` }), "form-tool", null).map(at),
      checkTool(sources({ [APP]: LIST }), "form-tool", null).map(at),
    ]).toEqual([
      ["1 tool-action A desk people act in, with no `useAction` run from a button or a form."],
      ["1 tool-action A form-tool people act in, with no `<form>` the entry is saved from."],
      [
        "1 tool-action A form-tool people act in, with no `<form>` the entry is saved from and no `useAction` run from a button or a form.",
      ],
    ]);
  });

  it("passes a tool that runs an action, and a tool BRIEF.md says has no actions", () => {
    const noActions =
      "# Brief\nPlaybook: board\nNo actions: actions are off on the Sales database.";
    expect([
      ...checkTool(sources({ [APP]: `${LIST}\n${ACTS}` }), "desk", null),
      ...checkTool(sources({ [APP]: FORM }), "form-tool", null),
      ...checkTool(sources({ [APP]: LIST }), "board", noActions),
    ]).toEqual([]);
  });

  it("holds a tool whose `No actions:` line gives no reason, and counts no action a template part takes", () => {
    const part = "src/components/app/row-action.tsx";
    expect([
      checkTool(sources({ [APP]: LIST }), "board", "No actions:").map(at),
      checkTool(sources({ [APP]: LIST, [part]: ACTS }), "desk", null).map(at),
    ]).toEqual([
      ["1 tool-action A board people act in, with no `useAction` run from a button or a form."],
      ["1 tool-action A desk people act in, with no `useAction` run from a button or a form."],
    ]);
  });

  it("holds a dashboard or an app of no kind to no action", () => {
    expect([
      ...checkTool(sources({ [APP]: LIST }), "monitor", null),
      ...checkTool(sources({ [APP]: LIST }), null, null),
    ]).toEqual([]);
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
