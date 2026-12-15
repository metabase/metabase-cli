import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  instanceLine,
  instanceOf,
  lookFromInstance,
  readInstanceLook,
} from "../../packages/cli/skill-data/data-app/template/scripts/instance-look";

const METABASE_CHARTS = [
  "#509EE3",
  "#88BF4D",
  "#A989C5",
  "#EF8C8C",
  "#F9D45C",
  "#F2A86F",
  "#98D9D9",
  "#7172AD",
];
const UNSET_SLOTS = Array.from({ length: 8 }, () => null);
const LATO = 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif';

function lookOf(settings: Record<string, unknown>) {
  return lookFromInstance(readInstanceLook(JSON.stringify(settings)));
}

describe("lookFromInstance", () => {
  it("gives Metabase's look, the one the template ships, to an instance that sets nothing", () => {
    const unset = {
      "application-colors": {},
      "application-font": "Lato",
      "application-font-files": null,
    };
    expect([lookFromInstance(readInstanceLook("none")), lookOf(unset)]).toEqual([look, look]);
  });

  it("makes the brand the accent, the button and the series' first, its chart colors next, Metabase's after", () => {
    const green = { brand: "#1a6b54", accent1: "#E8A33D", accent2: "#5B8DEF" };
    expect(lookOf({ "application-colors": green })).toEqual({
      ...look,
      name: "Instance",
      accent: "#1A6B54",
      accentInk: "#1A6B54",
      primary: "#1A6B54",
      charts: ["#1A6B54", "#E8A33D", "#5B8DEF", ...METABASE_CHARTS.slice(0, 5)],
      families: { ...look.families, green: "#E8A33D", purple: "#5B8DEF" },
    });
  });

  it("gives every family Metabase's chart color where the instance's colors can't be read", () => {
    expect(lookFromInstance(readInstanceLook("none")).families).toEqual({
      blue: "#509EE3",
      green: "#88BF4D",
      purple: "#A989C5",
      red: "#EF8C8C",
      yellow: "#F9D45C",
      orange: "#F2A86F",
      teal: "#98D9D9",
      indigo: "#7172AD",
    });
  });

  it("keeps Metabase's brand and fills the series past a brand repeated as a chart color", () => {
    expect([
      lookOf({ "application-colors": { accent0: "#F00" } }).accent,
      lookOf({ "application-colors": { brand: "#FFCC00", accent0: "#ffcc00" } }).charts,
    ]).toEqual(["#509EE3", ["#FFCC00", ...METABASE_CHARTS.slice(0, 7)]]);
  });

  it("leads the font stack with the instance's font, its own files under Metabase's Custom family", () => {
    const files = [
      { src: "https://fonts.example.com/a.woff2", fontWeight: 400, fontFormat: "woff2" },
    ];
    const named = lookOf({ "application-font": "Inter" });
    const custom = lookOf({ "application-font": "Inter", "application-font-files": files });
    expect([named.font, named.fontFiles, custom.font, custom.fontFiles]).toEqual([
      `"Inter", ${LATO}`,
      [],
      `"Custom", ${LATO}`,
      files,
    ]);
  });
});

describe("readInstanceLook", () => {
  it("refuses a setting that isn't the shape Metabase gives it", () => {
    const read = (settings: unknown) => () => readInstanceLook(JSON.stringify(settings));
    expect(read({ "application-colors": { brand: "green" } })).toThrow(
      `application-colors' brand is "green", not a #RRGGBB color.`,
    );
    expect(read({ "application-font-files": [{ src: "a.woff2" }] })).toThrow(
      `application-font-files lists {"src":"a.woff2"}, not a file with a src, a fontWeight and a fontFormat.`,
    );
    expect(read([])).toThrow("The instance's settings are [], not an object of settings by key.");
  });
});

describe("instanceLine and instanceOf", () => {
  it("keep the read on one line of BRIEF.md and read it back", () => {
    const read = '{\n  "application-colors": { "brand": "#FFCC00" }\n}';
    const line = instanceLine(read);
    expect([line, instanceOf(`# Brief\n${line}\n`), instanceOf("# Brief\n")]).toEqual([
      'Instance: {"application-colors":{"brand":"#FFCC00"}}',
      { brand: "#FFCC00", charts: [], slots: UNSET_SLOTS, font: null },
      { brand: null, charts: [], slots: UNSET_SLOTS, font: null },
    ]);
  });
});
