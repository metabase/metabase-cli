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
  it("passes a dashboard page with two Metabase charts, and holds an app of no kind to none", () => {
    const twoCharts = `${chart("Trend", "line")}\n${chart("Mix", "bar")}`;
    const table = chart("Orders", "table");
    expect([
      ...checkApp(sources({ [APP]: twoCharts }), "monitor"),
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
