import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  INSTANCE_READ,
  brandLine,
  brandOf,
  instanceLine,
  instanceOf,
  lookFromInstance,
  readBrand,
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
const UI_SKILL = resolve(import.meta.dirname, "../../packages/cli/skill-data/data-app-ui/SKILL.md");
const LATO = 'Lato, system-ui, -apple-system, "Segoe UI", sans-serif';

function brandRead(brand: string): string {
  return JSON.stringify({ "application-colors": { brand } });
}

function lookOf(settings: Record<string, unknown>) {
  return lookFromInstance(readInstanceLook(JSON.stringify(settings)), null);
}
const NONE = readInstanceLook("none");

describe("lookFromInstance", () => {
  it("gives Metabase's look, the one the template ships, to an instance that sets nothing", () => {
    const unset = {
      "application-colors": {},
      "application-font": "Lato",
      "application-font-files": null,
    };
    expect([lookFromInstance(NONE, null), lookOf(unset)]).toEqual([look, look]);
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
      breakout: ["#1A6B54", "#E8A33D", "#5B8DEF", ...METABASE_CHARTS.slice(0, 5)],
    });
  });

  it("lays the brand a request names over the instance's, the chart colors as they were", () => {
    const teal = { brand: "#0D5C63", accent0: "#44A1A0" };
    expect(
      lookFromInstance(readInstanceLook(JSON.stringify({ "application-colors": teal })), "#7C3AED"),
    ).toEqual({
      ...look,
      name: "Instance",
      accent: "#7C3AED",
      accentInk: "#7C3AED",
      primary: "#7C3AED",
      charts: ["#7C3AED", "#44A1A0", ...METABASE_CHARTS.slice(0, 6)],
      breakout: ["#7C3AED", "#44A1A0", ...METABASE_CHARTS.slice(0, 6)],
    });
  });

  it("breaks a chart out in shades of the brand a request names where the instance sets no chart colors", () => {
    const branded = readInstanceLook(brandRead("#0D5C63"));
    const shades = ["#7C3AED", "#5B03BC", "#9A74FF", "#370177"];
    expect([lookFromInstance(NONE, "#7C3AED"), lookFromInstance(branded, "#7C3AED")]).toEqual([
      expect.objectContaining({
        charts: ["#7C3AED", ...METABASE_CHARTS.slice(0, 7)],
        breakout: shades,
      }),
      expect.objectContaining({
        charts: ["#7C3AED", ...METABASE_CHARTS.slice(0, 7)],
        breakout: shades,
      }),
    ]);
  });

  it("derives no breakout colors from an instance's brand with no chart colors, as its own dashboards draw", () => {
    const mixed = ["#0D5C63", ...METABASE_CHARTS.slice(0, 7)];
    expect(lookOf({ "application-colors": { brand: "#0D5C63" } })).toEqual(
      expect.objectContaining({ charts: mixed, breakout: mixed }),
    );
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

  it("takes the opaque #RRGGBBAA Metabase's color picker saves, and refuses a see-through one", () => {
    expect(readInstanceLook(brandRead("#509ee3ff")).brand).toBe("#509EE3");
    expect(() => readInstanceLook(brandRead("#509ee380"))).toThrow(
      `application-colors' brand is "#509ee380", a see-through color: Metabase saves its colors opaque.`,
    );
  });

  it("refuses a read whose settings an environment variable hides, and asks for the colors instead", () => {
    const hidden = JSON.stringify({ "application-font": "Inter", env: ["MB_APPLICATION_COLORS"] });
    expect(() => readInstanceLook(hidden)).toThrow(
      `The instance sets its look with MB_APPLICATION_COLORS, an environment variable whose value Metabase never shows. Ask the user for the brand's colors and pass them in place of the read, as --instance '{"application-colors":{"brand":"#RRGGBB"}}', or pass --instance none for Metabase's look and say so in your final message.`,
    );
    expect(readInstanceLook(JSON.stringify({ "application-font": "Inter", env: [] }))).toEqual({
      brand: null,
      charts: [],
      font: { family: "Inter", files: [] },
    });
  });

  it("is the read data-app-ui's skill hands the agent", () => {
    expect(readFileSync(UI_SKILL, "utf8")).toContain(`\`${INSTANCE_READ}\``);
  });
});

describe("readBrand", () => {
  it("reads a #RGB or #RRGGBB brand as #RRGGBB, and refuses a name", () => {
    expect([readBrand("#7c3aed"), readBrand(" #fc0 ")]).toEqual(["#7C3AED", "#FFCC00"]);
    expect(() => readBrand("violet")).toThrow('The brand is "violet", not a #RRGGBB color.');
  });
});

describe("brandLine and brandOf", () => {
  it("keep the requested brand on one line of BRIEF.md and read it back, or none", () => {
    const line = brandLine("#7C3AED");
    expect([line, brandOf(`# Brief\n${line}\n`), brandOf("# Brief\n")]).toEqual([
      "Brand: #7C3AED",
      "#7C3AED",
      null,
    ]);
  });
});

describe("instanceLine and instanceOf", () => {
  it("keep the read on one line of BRIEF.md and read it back", () => {
    const read = '{\n  "application-colors": { "brand": "#FFCC00" }\n}';
    const line = instanceLine(read);
    expect([line, instanceOf(`# Brief\n${line}\n`), instanceOf("# Brief\n")]).toEqual([
      'Instance: {"application-colors":{"brand":"#FFCC00"}}',
      { brand: "#FFCC00", charts: [], font: null },
      { brand: null, charts: [], font: null },
    ]);
  });
});
