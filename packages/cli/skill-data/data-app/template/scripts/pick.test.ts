import { describe, expect, it } from "vitest";

import { LOOKS } from "../src/looks";
import {
  HAND_SIZE,
  bandsAsked,
  briefTemplate,
  dealLooks,
  findLook,
  hashText,
  isPlaybookName,
  lookHueGap,
  lookModule,
  seedsOf,
} from "./pick";
import type { BandChoice, DealtLook } from "./pick";

const MIN_HAND_HUE_GAP = 60;

const REQUESTS = [
  ["Refund desk", "Approve refunds and reconcile payouts"],
  ["Store flags", "Flag stores with stockouts for follow-up"],
  ["Live ops", "A live operations panel for area managers"],
  ["Reorder board", "Track reorder requests by status"],
  ["Menu explorer", "Explore which drinks sell where"],
  ["Shift planner", "Plan staff shifts for next week"],
  ["Year in review", "A story of our year"],
] as const;

function deal(name: string, request = "", bands: BandChoice = "auto") {
  return dealLooks({ name, request, bands });
}

const names = (hand: DealtLook[]) => hand.map(({ look }) => look.name);

describe("hashText", () => {
  it("hashes a name the same on every machine", () => {
    expect([hashText(""), hashText("a"), hashText("store flags")]).toEqual([
      2872998923, 444641715, 238839739,
    ]);
  });
});

describe("dealLooks", () => {
  it("leads with the look whose keywords the request names, singular or plural", () => {
    const [first] = deal("Refund desk", "Approve refunds and reconcile payouts");
    expect([first.look.name, first.matched, first.fit]).toEqual([
      "Graphite",
      ["refund", "payout", "reconcile"],
      9,
    ]);
  });

  it("deals three looks, each apart from the others in hue, for every request", () => {
    const crowded = REQUESTS.flatMap(([name, request]) => {
      const hand = deal(name, request);
      const close = hand.flatMap((first, index) =>
        hand
          .slice(index + 1)
          .filter((second) => lookHueGap(first.look, second.look) < MIN_HAND_HUE_GAP),
      );
      return hand.length === HAND_SIZE && close.length === 0 ? [] : [name];
    });
    expect(crowded).toEqual([]);
  });

  it("deals a new band when one fits nearly as well", () => {
    const bands = deal("Year in review", "A story of our year").map(({ look }) => look.band);
    expect(new Set(bands).size).toBeGreaterThan(1);
  });

  it("deals the same hand for the same name and request, whatever their case", () => {
    expect(names(deal("Store Flags", "Flag stores"))).toEqual(
      names(deal("store flags", "flag stores")),
    );
  });

  it("deals a dark look only when the request's words suit it, unless asked", () => {
    const quiet = deal("Menu explorer", "Explore which drinks sell where");
    const live = deal("Live ops", "A live operations panel for area managers");
    const asked = deal("Shift planner", "", "dark");
    const light = deal("Live ops", "A live operations panel", "light");
    expect([
      quiet.some(({ look }) => look.band === "dark"),
      live[0].look.band,
      asked.every(({ look }) => look.band === "dark"),
      light.some(({ look }) => look.band === "dark"),
    ]).toEqual([false, "dark", true, false]);
  });
});

describe("bandsAsked", () => {
  it("reads a request for dark or light by name, and nothing else", () => {
    expect([
      bandsAsked("Build it in dark mode"),
      bandsAsked("A light theme, please"),
      bandsAsked("Find stores where stock runs dark"),
    ]).toEqual(["dark", "light", "auto"]);
  });
});

describe("findLook", () => {
  it("finds a catalogue look by name, whatever its case", () => {
    expect([findLook("ember")?.name, findLook("Teal")]).toEqual(["Ember", null]);
  });
});

describe("lookModule", () => {
  it("writes the look's seeds as src/look.ts", () => {
    const ember = LOOKS.find(({ name }) => name === "Ember");
    expect(ember && lookModule(seedsOf(ember))).toBe(
      [
        "// The look's seeds: `npm run look -- --use <name>` replaces this file. A look the request names",
        '// (a brand color, "dark") goes in these same fields, and BRIEF.md says why.',
        'import type { LookSeeds } from "./looks";',
        "",
        "export const look: LookSeeds = {",
        '  name: "Ember",',
        '  band: "light",',
        '  ground: "neutral",',
        '  accent: "#E8590C",',
        '  second: "#1C7ED6",',
        '  shell: "tint",',
        '  type: "editorial"',
        "};",
        "",
      ].join("\n"),
    );
  });
});

describe("briefTemplate", () => {
  it("starts the picks block with the playbook and the dealt looks to pick from", () => {
    const hand = deal("Refund desk", "Approve refunds and reconcile payouts");
    const lines = briefTemplate(hand, "desk").split("\n");
    expect([lines[7], lines[16]]).toEqual([
      "Playbook: desk",
      `Look: <one of: ${names(hand).join(", ")}>, because <why its ground and accent carry this request>`,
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
