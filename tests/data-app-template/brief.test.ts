import { describe, expect, it } from "vitest";

import {
  briefTemplate,
  isPlaybookName,
} from "../../packages/cli/skill-data/data-app/template/scripts/brief";

describe("briefTemplate", () => {
  it("starts the picks block with the playbook and Metabase's look, its accent filled in", () => {
    const lines = briefTemplate("desk").split("\n");
    expect([lines[7], lines[16]]).toEqual([
      "Playbook: desk",
      "Look: Metabase, accent #509EE3: <where the brand blue goes in this app: the primary action, the selection, the first series>",
    ]);
  });

  it("ends with the System section, a record component first for an internal app", () => {
    const system = (playbook: "desk" | "monitor") => {
      const lines = briefTemplate(playbook).split("\n");
      const start = lines.indexOf("System:");
      return lines.slice(start, lines.indexOf("Waivers: none"));
    };
    const component =
      "    - <component name>: <its variants>; <its states>; <why this app needs it>";
    expect([system("desk").slice(5), system("monitor").slice(5)]).toEqual([
      [
        "  Components:",
        "    - <component name> (record): <the item as the document it is>; <its states>; <why>",
        component,
        component,
      ],
      ["  Components:", component, component],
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
