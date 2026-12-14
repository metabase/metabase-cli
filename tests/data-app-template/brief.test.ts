import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  briefTemplate,
  isPlaybookName,
} from "../../packages/cli/skill-data/data-app/template/scripts/brief";

const METABASE = { instance: "Instance: none", look };

describe("briefTemplate", () => {
  it("starts the picks block with the playbook, the instance read and the look, its accent filled in", () => {
    const lines = briefTemplate("desk", METABASE).split("\n");
    expect([lines[7], lines[16], lines[17]]).toEqual([
      "Playbook: desk",
      "Instance: none",
      "Look: Metabase, accent #509EE3: <where the brand goes in this app: the primary action, the selection, the first series>",
    ]);
  });

  it("ends with the System section: the intent, the page's tree and its components, RecordPane first for an internal app", () => {
    const system = (playbook: "desk" | "monitor") => {
      const lines = briefTemplate(playbook, METABASE).split("\n");
      const start = lines.indexOf("System:");
      return lines.slice(start, lines.indexOf("Waivers: none"));
    };
    const head = [
      "System:",
      "  Intent: <one line: what this interface should feel like to the person using it, and why>",
      "  Tree: <the page as a component tree from src/components/app, e.g. AppShell › PageHeader › KpiRow(4 KpiTile) › ChartCard(trend) › Section(pair: ChartCard, ChartCard) › Section(stack: DataTable)>",
      "  Components:",
    ];
    const component =
      "    - <component>: <the variants and states this app uses>; <why this app needs it>";
    expect([system("desk"), system("monitor")]).toEqual([
      [
        ...head,
        "    - RecordPane (record): <the item as the document it is>; <its states>; <why>",
        component,
        component,
      ],
      [...head, component, component],
    ]);
  });
});

describe("isPlaybookName", () => {
  it("knows the seven playbooks and nothing from Object's prototype", () => {
    expect([
      isPlaybookName("monitor"),
      isPlaybookName("form-tool"),
      isPlaybookName("toString"),
    ]).toEqual([true, true, false]);
  });
});
