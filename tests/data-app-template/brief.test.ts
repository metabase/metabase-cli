import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  briefTemplate,
  isPlaybookName,
} from "../../packages/cli/skill-data/data-app/template/scripts/brief";

const METABASE = { instance: "Instance: none", brand: null, look };

describe("briefTemplate", () => {
  it("writes the request, the playbook, the job, the agent's own idea, the instance read, the look and the closing line", () => {
    expect(briefTemplate("none", METABASE).split("\n")).toEqual([
      "# Brief",
      "",
      "Request: <the user's request, in one line>",
      "Playbook: none",
      "Job: <who uses this app, and the job it does for them>",
      "Idea: <the one idea this app is built on, and why it fits this data and this reader: what it shows or lets people do that a generic page of this data wouldn't>",
      "Instance: none",
      "Look: Metabase, accent #509EE3: <where the brand goes in this app: the primary action, the selection, the first series>",
      "Tell the user: <one line: what you built, and why it fits the request>",
      "",
    ]);
  });

  it("keeps the brand the request names on its own line, after the instance read", () => {
    const lines = briefTemplate("none", { ...METABASE, brand: "#7C3AED" }).split("\n");
    expect(lines.slice(6, 8)).toEqual(["Instance: none", "Brand: #7C3AED"]);
  });
});

describe("isPlaybookName", () => {
  it("knows no name it has no playbook for, nor anything from Object's prototype", () => {
    expect([isPlaybookName("monitor"), isPlaybookName("toString")]).toEqual([false, false]);
  });
});
