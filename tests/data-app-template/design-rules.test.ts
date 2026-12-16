import { describe, expect, it } from "vitest";

import {
  briefPlaybook,
  checkApp,
  checkSource,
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
  it("flags an id rendered as a child or a rendered prop", () => {
    const code = panel([
      "    <span>{row.store_id}</span>",
      "    <ListRow title={`Customer ${row.customerId}`} />",
    ]);
    expect(checkSource(APP, code).map(at)).toEqual([
      "3 raw-id Shows a raw id: row.store_id.",
      "4 raw-id Shows a raw id: row.customerId.",
    ]);
  });

  it("flags an id column in upper case, as the Sample Database names it", () => {
    const code = panel([
      "    <td>{row.USER_ID}</td>",
      "    <span>{row.ID}</span>",
      '    <span>{row["STORE_ID"]}</span>',
    ]);
    expect(checkSource(APP, code).map(at)).toEqual([
      "3 raw-id Shows a raw id: row.USER_ID.",
      "4 raw-id Shows a raw id: row.ID.",
      '5 raw-id Shows a raw id: row["STORE_ID"].',
    ]);
  });

  it("passes a name that only ends in id, such as paid or valid", () => {
    const code = panel(["    <span>{row.paid}</span>", "    <span>{row.Valid}</span>"]);
    expect(checkSource(APP, code)).toEqual([]);
  });

  it("flags an id after &&, ! or satisfies", () => {
    const code = panel([
      "    {top && `Top customer ${top.user_id}`}",
      "    <span>{row.store_id!}</span>",
      "    <span>{row.store_id satisfies string}</span>",
    ]);
    expect(checkSource(APP, code).map(at)).toEqual([
      "3 raw-id Shows a raw id: top.user_id.",
      "4 raw-id Shows a raw id: row.store_id.",
      "5 raw-id Shows a raw id: row.store_id.",
    ]);
  });

  it("flags an id handed to a part's name, sentence, figure or aside", () => {
    const code = panel([
      "    <AppShell name={row.store_id} />",
      '    <PageHeader title="Stores" sentence={`Store ${row.store_id} led`} />',
      "    <Split figure={row.store_id} aside={row.region_id} />",
    ]);
    expect(checkSource(APP, code).map(at)).toEqual([
      "3 raw-id Shows a raw id: row.store_id.",
      "4 raw-id Shows a raw id: row.store_id.",
      "5 raw-id Shows a raw id: row.store_id.",
      "5 raw-id Shows a raw id: row.region_id.",
    ]);
  });

  it("flags an id in a field a part draws: a legend item's name or a column's cell", () => {
    const code = [
      "const items = rows.map((row) => ({ name: row.name ?? row.store_id, color, value }));",
      'const columns = [{ header: "Store", cell: (row: Row) => row.store_id }];',
    ].join("\n");
    expect(checkSource(APP, code).map(at)).toEqual([
      "1 raw-id Shows a raw id: row.store_id.",
      "2 raw-id Shows a raw id: row.store_id.",
    ]);
  });

  it("passes an id in a field no part draws, or one a name is looked up by", () => {
    const code = [
      "const items = rows.map((row) => ({ id: row.store_id, name: names.get(row.store_id) }));",
      'const columns = [{ header: "Store", key: (row: Row) => row.store_id }];',
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([]);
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

  it("passes a number people read, which the text marks with # right before it", () => {
    const code = panel([
      "    <span>Order #{row.order_id}</span>",
      "    <li>#{ticket.id} {ticket.subject}</li>",
    ]);
    expect(checkSource(APP, code)).toEqual([]);
  });

  it("passes a number people read that a template literal marks with # right before it", () => {
    const code = panel([
      "    <span>{`Order #${row.order_id}`}</span>",
      "    <ListRow title={`Ticket ${ticket.subject} (#${ticket.id})`} />",
    ]);
    expect(checkSource(APP, code)).toEqual([]);
  });

  it("flags an id whose # stands apart from it or after it", () => {
    const code = panel([
      "    <span>Order # {row.order_id}</span>",
      "    <span>{row.store_id}#</span>",
    ]);
    expect(checkSource(APP, code).map(at)).toEqual([
      "3 raw-id Shows a raw id: row.order_id.",
      "4 raw-id Shows a raw id: row.store_id.",
    ]);
  });

  it("flags an id shown in place of an empty name", () => {
    const code = panel(["    <span>{row.account_name ?? `Account ${row.account_id}`}</span>"]);
    expect(checkSource(APP, code).map(at)).toEqual(["3 raw-id Shows a raw id: row.account_id."]);
  });

  it("writes a finding as one FAIL line with its fix", () => {
    const [finding] = checkSource(APP, panel(["    <span>{row.store_id}</span>"]));
    expect(finding === undefined ? null : formatFinding(finding)).toBe(
      "FAIL raw-id src/App.tsx:3 Shows a raw id: row.store_id. Fix: join the entity's name in the query and show that, an empty one as \"Unknown\"; only a number people read, such as an order's, may show, with `#` right before it: `Order #{row.order_id}`.",
    );
  });

  it("quotes an id access a formatter broke over two lines on one line", () => {
    const code = panel(["    <span>{row", "      .store_id}</span>"]);
    expect(checkSource(APP, code).map(at)).toEqual(["3 raw-id Shows a raw id: row.store_id."]);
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

function floor(file: string, charts: number): string[] {
  return [file, `This page draws ${charts} Metabase chart${charts === 1 ? "" : "s"}, under 2.`];
}

function found(app: Map<string, string>): string[][] {
  return checkApp(app, "monitor").map((finding) => [finding.file, finding.message]);
}

describe("checkApp", () => {
  it("passes a dashboard page with two Metabase charts, and holds an app of no kind to none", () => {
    const twoCharts = `${chart("Trend", "line")}\n${chart("Mix", "bar")}`;
    const table = chart("Orders", "table");
    expect([
      ...checkApp(sources({ [APP]: twoCharts }), "monitor"),
      ...checkApp(sources({ [APP]: table }), null),
    ]).toEqual([]);
  });

  it("counts one chart per question element, however many visualizations its card can take", () => {
    const page = [
      "export default function Sales() {",
      '  const card = useMemo(() => ({ query, visualization: narrow ? "row" : "pie" }), [query]);',
      "  return <StaticQuestion card={card} height={320} />;",
      "}",
    ].join("\n");
    expect(found(sources({ "src/pages/Sales.tsx": page }))).toEqual([
      floor("src/pages/Sales.tsx", 1),
    ]);
  });

  it("counts an element drawn per item of a list as two or more, and the larger branch of a condition", () => {
    const app = sources({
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
    expect(found(app)).toEqual([floor("src/pages/Mix.tsx", 1)]);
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
        'const VISUALIZATION = "bar";',
        "export default function Orders() {",
        "  return <Trend />;",
        "}",
      ].join("\n"),
      "src/pages/helpers.tsx": "export const label = (name: string) => <b>{name}</b>;",
    });
    expect(found(app)).toEqual([floor("src/pages/Orders/index.tsx", 1)]);
  });

  it("counts no table or number card as a chart", () => {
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
    });
    expect(found(app)).toEqual([floor("src/pages/Orders.tsx", 0), floor("src/pages/Sales.tsx", 1)]);
  });

  it("counts a card whose visualization the file doesn't spell out", () => {
    const page = [
      'import { trend, mix } from "@metabase/specs";',
      "export default function Trend() {",
      "  return <><Chart result={a} spec={trend} /><StaticQuestion card={{ query, visualization: mix.kind }} /></>;",
      "}",
    ].join("\n");
    expect(found(sources({ "src/pages/Trend.tsx": page }))).toEqual([]);
  });

  it("counts a card whose visualization comes from a const", () => {
    const page = [
      'const TREND = "line";',
      "export default function Trend() {",
      "  const card = useMemo(() => ({ query, visualization: TREND }), [query]);",
      "  return <><StaticQuestion card={card} height={320} /><StaticQuestion card={card} height={320} /></>;",
      "}",
    ].join("\n");
    expect(found(sources({ "src/pages/Trend.tsx": page }))).toEqual([]);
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
