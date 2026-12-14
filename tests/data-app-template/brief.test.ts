import { describe, expect, it } from "vitest";

import {
  applyRoll,
  briefTemplate,
  candidatesOf,
  isPlaybookName,
  rolledLabel,
} from "../../packages/cli/skill-data/data-app/template/scripts/brief";

const CANDIDATES = [
  "  P1. The drinks: light neutral ground, accent #B5179E, second #2A9D5C, rounded",
  "  P2. The night shift: dark cool ground, accent #4DABF7, second #FFA94D, grotesk",
  "  P3. The streets: light cool ground, accent #D1495B, second #2E86AB, humanist",
  "  P4. The ops floor: mid neutral ground, accent #E07A1F, second #3D5A80, sans",
  "  P5. The customers: light neutral ground, accent #7A3BD1, second #1E9E8F, editorial",
];

function brief(rut: string, candidates: string[], roll: string): string {
  return ["# Brief", rut, "Palettes:", ...candidates, roll, "Look: <the look>"].join("\n");
}

const READY = brief(
  "Rut: Metabase blue on grey; a teal; both excluded",
  CANDIDATES,
  "Roll: <written by npm run roll>",
);

describe("briefTemplate", () => {
  it("starts the picks block with the playbook, the rut, five candidates, the roll and the Look line", () => {
    const lines = briefTemplate("desk").split("\n");
    expect([lines[7], lines[16], lines[17], lines[18], lines[23], lines[24]]).toEqual([
      "Playbook: desk",
      "Rut: <the category's default palette>; <your own first instinct for this app>; both excluded",
      "Palettes:",
      "  P1. <a reading of the subject unlike the others>: <light, mid or dark> <neutral or cool> ground, accent <#RRGGBB>, second <#RRGGBB>, <type>",
      "Roll: <written by npm run roll>",
      "Look: <the name in src/look.ts>, the rolled <P1 to P5>: <who uses it, where, under what light>, so <light or dark>; <Restrained, or Committed and the region it owns>; accent <#RRGGBB>, <what it means in this reading>; second <#RRGGBB>",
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

  it("leaves every candidate unfilled", () => {
    expect(candidatesOf(briefTemplate("desk"))).toEqual([]);
  });
});

describe("applyRoll", () => {
  it("writes the candidate at the rolled position on the Roll line", () => {
    const rolled = applyRoll(READY, 3);
    expect(
      typeof rolled === "string" ? rolled : [rolled.candidate, rolledLabel(rolled.brief)],
    ).toEqual([
      {
        label: "P3",
        line: "The streets: light cool ground, accent #D1495B, second #2E86AB, humanist",
      },
      "P3",
    ]);
  });

  it("refuses to roll before five candidates and the Rut line are filled, and to roll twice", () => {
    const four = brief(
      "Rut: Metabase blue on grey; a teal; both excluded",
      CANDIDATES.slice(0, 4),
      "Roll: <written by npm run roll>",
    );
    const noRut = brief("Rut: <the category's default palette>", CANDIDATES, "Roll: <x>");
    const twice = brief(
      "Rut: Metabase blue on grey; a teal; both excluded",
      CANDIDATES,
      "Roll: P2",
    );
    expect([applyRoll(four, 1), applyRoll(noRut, 1), applyRoll(twice, 1)]).toEqual([
      "BRIEF.md has 4 filled candidate palettes, not 5: fill in P1 to P5 first.",
      "BRIEF.md's Rut line is not filled in: name the category's default and your first instinct first.",
      "BRIEF.md already rolled P2: build it.",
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
