import { describe, expect, it } from "vitest";

import { briefTemplate, isPlaybookName } from "./brief";

describe("briefTemplate", () => {
  it("starts the picks block with the playbook and a Look line to compose", () => {
    const lines = briefTemplate("desk").split("\n");
    expect([lines[7], lines[16]]).toEqual([
      "Playbook: desk",
      "Look: <the name in src/look.ts>: <who uses it, where, under what light>, so <light or dark>; <Restrained, or Committed and the region it owns>; not <the category's default palette>; accent <#RRGGBB>, <what it means in this product>; second <#RRGGBB>",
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
