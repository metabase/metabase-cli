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
