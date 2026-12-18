import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  briefTemplate,
  isPlaybookName,
} from "../../packages/cli/skill-data/data-app/template/scripts/brief";

const METABASE = { instance: "Instance: none", brand: null, look };
const FAMILIES =
  "Families: blue #509EE3, green #88BF4D, purple #A989C5, red #EF8C8C, yellow #F9D45C, orange #F2A86F, teal #98D9D9, indigo #7172AD";

describe("briefTemplate", () => {
  it("writes the request, the playbook, the job, the layout, the agent's own idea, the instance read, the story families, the look and the closing line", () => {
    expect(briefTemplate("monitor", METABASE).split("\n")).toEqual([
      "# Brief",
      "",
      "Request: <the user's request, in one line>",
      "Playbook: monitor",
      "Job: <who uses this app, and the job it does for them>",
      "Layout: <the data's shape first (dates, two sources, people, a checklist, a few items that each take reading, a target…), then the layout from the playbook's Lay it out from the data where it has one, otherwise the layout that shape asks for, then whether the usual layout of this kind beats it, and why>",
      "Idea: <the one idea this app is built on, and why it fits this data and this reader: what it shows or lets people do that a generic page of this data wouldn't>",
      "Instance: none",
      FAMILIES,
      "Look: Metabase, accent #509EE3: <where the brand goes in this app: the primary action, the selection, the first series>",
      "Tell the user: <one line: what you built, and why it fits the request>",
      "",
    ]);
  });

  it("keeps the brand the request names on its own line, after the instance read", () => {
    const lines = briefTemplate("none", { ...METABASE, brand: "#7C3AED" }).split("\n");
    expect(lines.slice(7, 9)).toEqual(["Instance: none", "Brand: #7C3AED"]);
  });
});

describe("isPlaybookName", () => {
  it("knows the seven playbooks and nothing from Object's prototype", () => {
    expect([
      isPlaybookName("monitor"),
      isPlaybookName("form-tool"),
      isPlaybookName("long-read"),
      isPlaybookName("story-cards"),
      isPlaybookName("deck"),
      isPlaybookName("toString"),
    ]).toEqual([true, true, true, true, true, false]);
  });
});
