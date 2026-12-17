import { describe, expect, it } from "vitest";

import {
  checkBrief,
  checkLook,
  checkSource,
  formatFinding,
} from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";
import type { Finding } from "../../packages/cli/skill-data/data-app/template/scripts/design-rules";
import {
  lookFromInstance,
  readInstanceLook,
} from "../../packages/cli/skill-data/data-app/template/scripts/instance-look";
import { look } from "../../packages/cli/skill-data/data-app/template/src/look";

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

  it("flags each arbitrary Tailwind class in a page file, not brackets in other strings, and leaves a part of the app's own its exact geometry", () => {
    const code = [
      "export const A = () => (",
      '  <div className="w-[340px] gap-region md:grid-cols-[1fr_2fr]">',
      "    <p className={`!text-[13px] ${tone}`}>Items [3] cost w-[340px]</p>",
      '    <span className={cn("[mask-type:luminance]", "hover:bg-[var(--x)]/50")} />',
      '    <i className="data-[state=open]:bg-surface" title="rows[0] of [draft], see https://x.com/a[1]" />',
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
        '3 arbitrary-value A Tailwind arbitrary value: "!text-[13px]".',
        '4 arbitrary-value A Tailwind arbitrary value: "[mask-type:luminance]".',
        '4 arbitrary-value A Tailwind arbitrary value: "hover:bg-[var(--x)]/50".',
      ],
      formatted:
        'FAIL arbitrary-value src/App.tsx:2 A Tailwind arbitrary value: "w-[340px]". Fix: use the scales in src/index.css (`text-label`, `gap-region`), or move the exact geometry into a part of your own in src/components/.',
      ownPart: [],
    });
  });
});

describe("checkBrief", () => {
  it("passes a filled brief that names its playbook and the look", () => {
    const brief = [
      "# Brief",
      "Request: A live ops panel for area managers, with a flag for follow-up.",
      "Playbook: none",
      "Job: area managers check their stores for trouble each morning and flag one.",
      "Idea: a night shift's handover: the <TroubleList> of stores out of stock reads first.",
      "Instance: none",
      "Look: Metabase, accent #509ee3: the flag button and the trouble list's picked store.",
      "Tell the user: Built a Monitor: managers need the stores in trouble first.",
    ].join("\n");
    expect(checkBrief(brief, look)).toEqual([]);
  });

  it("flags a missing brief, placeholders, missing lines, a playbook the eval can't read and another look", () => {
    const brief = [
      "# Brief",
      "Request: <the user's request, in one line>",
      "Playbook: monitor, because it watches stores",
      "Look: Ember, because it is warm.",
    ].join("\n");
    expect([checkBrief(null, look), checkBrief(brief, look)].map((found) => found.map(at))).toEqual(
      [
        ["1 brief BRIEF.md is missing."],
        [
          '1 brief No "Job:" line.',
          '1 brief No "Idea:" line.',
          '1 brief No "Instance:" line.',
          '1 brief No "Tell the user:" line.',
          "2 brief An unfilled placeholder: <the user's request, in one line>.",
          "3 brief The Playbook line isn't exactly one of none.",
          "4 brief The Look line doesn't name Metabase and its accent #509EE3, from src/look.ts.",
        ],
      ],
    );
  });
});

describe("checkLook", () => {
  it("passes the look the brief's Instance and Brand lines give", () => {
    const violet = lookFromInstance(readInstanceLook("none"), "#7C3AED");
    expect([
      checkLook(look, "Instance: none\n"),
      checkLook(look, null),
      checkLook(violet, "Instance: none\nBrand: #7C3AED\n"),
    ]).toEqual([[], [], []]);
  });

  it("fails an edited look, another instance's look and an Instance line that isn't a read", () => {
    expect([
      checkLook({ ...look, accent: "#E8A33D" }, "Instance: none\n"),
      checkLook(look, 'Instance: {"application-colors":{"brand":"#1A6B54"}}\n'),
      checkLook(look, 'Instance: {"application-colors":"green"}\n'),
    ]).toEqual([
      [
        {
          file: "src/look.ts",
          line: 1,
          rule: "look",
          message: "It isn't the look the instance gives.",
        },
      ],
      [
        {
          file: "src/look.ts",
          line: 1,
          rule: "look",
          message: "It isn't the look the instance gives.",
        },
      ],
      [
        {
          file: "src/look.ts",
          line: 1,
          rule: "look",
          message:
            "BRIEF.md's Instance or Brand line isn't what `npm run brief` wrote: application-colors is \"green\", not an object of colors.",
        },
      ],
    ]);
  });
});
