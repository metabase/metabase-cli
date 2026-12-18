import { describe, expect, it } from "vitest";

import {
  checkSource,
  formatFinding,
} from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";
import type { Finding } from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";

const APP = "src/App.tsx";

function at({ line, rule, message }: Finding): string {
  return `${line} ${rule} ${message}`;
}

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

  it("passes a number people read, which the text marks with # right before it", () => {
    const code = panel([
      "    <span>Order #{row.order_id}</span>",
      "    <li>#{ticket.id} {ticket.subject}</li>",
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
