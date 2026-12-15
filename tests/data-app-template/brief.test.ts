import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  briefTemplate,
  isPlaybookName,
} from "../../packages/cli/skill-data/data-app/template/scripts/brief";

const METABASE = { instance: "Instance: none", look };

describe("briefTemplate", () => {
  it("writes the request, the playbook, the job, the agent's own idea, the instance read, the look and the closing line", () => {
    expect(briefTemplate("desk", METABASE).split("\n")).toEqual([
      "# Brief",
      "",
      "Request: <the user's request, in one line>",
      "Playbook: desk",
      "Job: <who uses this app, and the job it does for them>",
      "Idea: <the one idea this app is built on, and why it fits this data and this reader: what it shows or lets people do that a generic page of this data wouldn't>",
      "Instance: none",
      "Look: Metabase, accent #509EE3: <where the brand goes in this app: the primary action, the selection, the first series>",
      "Tell the user: <one line: what you built, and why it fits the request>",
      "",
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
