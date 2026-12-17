import { describe, expect, it } from "vitest";

import {
  checkBrief,
  checkSource,
  formatFinding,
  isTemplatePart,
} from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";
import type { Finding } from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";

const APP = "src/App.tsx";

function at({ line, rule, message }: Finding): string {
  return `${line} ${rule} ${message}`;
}

describe("checkSource", () => {
  it("passes an id a control holds as its value or name rather than shows", () => {
    const code = [
      "export const A = () => (",
      "  <select name={field.store_id}>",
      "    <option value={row.store_id}>{row.store_name}</option>",
      "  </select>",
      ");",
    ].join("\n");
    expect(checkSource(APP, code)).toEqual([]);
  });

  it("flags a raw id rendered as a child, a rendered prop or literal text", () => {
    const code = [
      "export const A = () => (",
      "  <div key={row.id} onClick={() => open(row.order_id)}>",
      "    <span>{row.store_id}</span>",
      "    <ListRow title={`Customer ${row.customerId}`} selected={false} onSelect={pick} />",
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

describe("checkBrief", () => {
  const LOOK = { name: "Metabase", accent: "#509EE3" };
  const FILLED = [
    "# Brief",
    "",
    "Request: A live ops panel for area managers, with a flag for follow-up.",
    "Playbook: none",
    "Job: area managers check their stores for trouble each morning and flag one.",
    "Idea: a night shift's handover: the <TroubleList> of stores out of stock reads first, each with its flag.",
    "Instance: none",
    "Look: Metabase, accent #509ee3: the flag button and the trouble list's picked store.",
    "Tell the user: Built a Monitor: managers need the stores in trouble first, with a flag on each.",
  ].join("\n");

  it("passes a filled brief that names its playbook and the look", () => {
    expect(checkBrief(FILLED, LOOK)).toEqual([]);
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
      '1 brief No "Instance:" line.',
      '1 brief No "Tell the user:" line.',
      "2 brief An unfilled placeholder: <the user's request, in one line>.",
      "3 brief The Playbook line isn't exactly one of none.",
      '4 brief The Look line doesn\'t name "Metabase", the look in src/look.ts.',
      "4 brief The Look line doesn't give the accent #509EE3, the one in src/look.ts.",
    ]);
  });
});
