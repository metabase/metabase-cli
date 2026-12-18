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

describe("checkSource", () => {
  it("flags a raw id rendered as a child, a rendered prop or literal text, not one held as a value or key", () => {
    const code = [
      "export const A = () => (",
      "  <div key={row.id} onClick={() => open(row.order_id)}>",
      "    <span>{row.store_id}</span>",
      "    <ListRow title={`Customer ${row.customerId}`} selected={false} onSelect={pick} />",
      "    <p>store_12 is late</p>",
      "    {selected === row.store_id && <Chip>Open</Chip>}",
      "    <option value={row.store_id}>{row.store_name}</option>",
      "  </div>",
      ");",
    ].join("\n");
    const findings = checkSource(APP, code);
    expect({ found: findings.map(at), formatted: formatFinding(findings[0]) }).toEqual({
      found: [
        "3 raw-id Shows a raw id: row.store_id.",
        "4 raw-id Shows a raw id: row.customerId.",
        '5 raw-id Shows a raw id: "store_12".',
      ],
      formatted:
        "FAIL raw-id src/App.tsx:3 Shows a raw id: row.store_id. Fix: join the entity's name in the query and show that.",
    });
  });
});
