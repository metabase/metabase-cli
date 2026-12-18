import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { look } from "../../packages/cli/skill-data/data-app/template/src/look";
import {
  INSTANCE_READ,
  brandLine,
  brandOf,
  familiesOf,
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

function lookOf(settings: object) {
  return lookFromInstance(readInstanceLook(JSON.stringify(settings)), null);
}

describe("lookFromInstance", () => {
  it("gives the look the template ships to an instance that sets nothing, read or not", () => {
    const unset = {
      "application-colors": {},
      "application-font": "Lato",
      "application-font-files": null,
    };
    expect([lookFromInstance(readInstanceLook("none"), null), lookOf(unset)]).toEqual([look, look]);
  });

  it("leads the series and the families with a brand that has no chart colors beside it, and never twice", () => {
    expect([
      lookOf({ "application-colors": { brand: "#1a6b54" } }),
      lookOf({ "application-colors": { brand: "#FFCC00", accent0: "#ffcc00" } }).charts,
    ]).toEqual([
      {
        brand: "#1A6B54",
        charts: ["#1A6B54", ...METABASE_CHARTS.slice(0, 7)],
        breakout: ["#1A6B54", ...METABASE_CHARTS.slice(0, 7)],
        families: {
          teal: "#1A6B54",
          blue: "#509EE3",
          green: "#88BF4D",
          purple: "#A989C5",
          red: "#EF8C8C",
          yellow: "#F9D45C",
          orange: "#F2A86F",
          "teal-2": "#98D9D9",
        },
        font: LATO,
        fontFamily: "Lato",
        fontFiles: [],
      },
      ["#FFCC00", ...METABASE_CHARTS.slice(1)],
    ]);
  });

  it("takes the instance's own chart colors as the series, each in its slot, the brand not among them", () => {
    const green = { brand: "#1a6b54", accent1: "#E8A33D", accent2: "#5B8DEF" };
    expect(lookOf({ "application-colors": green }).charts).toEqual([
      "#509EE3",
      "#E8A33D",
      "#5B8DEF",
      ...METABASE_CHARTS.slice(3),
    ]);
  });

  it("puts the instance's brand's family first, ahead of its chart colors", () => {
    const green = { brand: "#1a6b54", accent1: "#E8A33D", accent2: "#5B8DEF" };
    expect(Object.entries(lookOf({ "application-colors": green }).families).slice(0, 3)).toEqual([
      ["teal", "#1A6B54"],
      ["blue", "#509EE3"],
      ["amber", "#E8A33D"],
    ]);
  });

  it("lays the brand a request names over the instance's, and adds its family first, the chart colors as they were", () => {
    const teal = { brand: "#0D5C63", accent0: "#44A1A0" };
    const read = readInstanceLook(JSON.stringify({ "application-colors": teal }));
    expect(lookFromInstance(read, "#7C3AED")).toEqual({
      brand: "#7C3AED",
      charts: ["#44A1A0", ...METABASE_CHARTS.slice(1)],
      breakout: ["#44A1A0", ...METABASE_CHARTS.slice(1)],
      families: {
        violet: "#7C3AED",
        teal: "#44A1A0",
        green: "#88BF4D",
        purple: "#A989C5",
        red: "#EF8C8C",
        yellow: "#F9D45C",
        orange: "#F2A86F",
        "teal-2": "#98D9D9",
      },
      font: LATO,
      fontFamily: "Lato",
      fontFiles: [],
    });
  });

  it("leads the font stack with the instance's font, its own files under Metabase's Custom family", () => {
    const files = [
      { src: "https://fonts.example.com/a.woff2", fontWeight: 400, fontFormat: "woff2" },
    ];
    const named = lookOf({ "application-font": "Inter" });
    const custom = lookOf({ "application-font": "Inter", "application-font-files": files });
    expect([named.font, custom.font, custom.fontFamily, custom.fontFiles]).toEqual([
      `"Inter", ${LATO}`,
      `"Custom", ${LATO}`,
      "Custom",
      files,
    ]);
  });

  it("declares a font Metabase ships from the files Metabase 65 serves for it, Slabo 27px with no bold", () => {
    const fontOf = (name: string) => {
      const { fontFamily, fontFiles } = lookOf({ "application-font": name });
      return { fontFamily, fontFiles };
    };
    expect([fontOf("PT Serif"), fontOf("Slabo 27px")]).toEqual([
      {
        fontFamily: "PT Serif",
        fontFiles: [
          { src: "app/fonts/PT_Serif/PTSerif-Regular.woff2", fontWeight: 400, fontFormat: "woff2" },
          { src: "app/fonts/PT_Serif/PTSerif-Bold.woff2", fontWeight: 700, fontFormat: "woff2" },
        ],
      },
      {
        fontFamily: "Slabo 27px",
        fontFiles: [
          {
            src: "app/fonts/Slabo_27px/Slabo27px-Regular.woff2",
            fontWeight: 400,
            fontFormat: "woff2",
          },
        ],
      },
    ]);
  });
});

describe("familiesOf", () => {
  it("names each color by its hue, numbers a second of a taken hue, and names a color with no hue grey and a deep orange brown", () => {
    expect(familiesOf(["#509EE3", "#1A4F8B", "#7F7F7F", "#6B3E01"])).toEqual({
      blue: "#509EE3",
      "blue-2": "#1A4F8B",
      grey: "#7F7F7F",
      brown: "#6B3E01",
    });
  });
});

describe("readInstanceLook", () => {
  it("refuses a color that isn't in hex", () => {
    const read = () =>
      readInstanceLook(JSON.stringify({ "application-colors": { brand: "green" } }));
    expect(read).toThrow(Error);
    expect(read).toThrow(
      `application-colors's brand is "green", not a color in hex such as #1A6B54.`,
    );
  });

  it("refuses a font file without a src, a weight and a format", () => {
    const read = () =>
      readInstanceLook(JSON.stringify({ "application-font-files": [{ src: "a.woff2" }] }));
    expect(read).toThrow(Error);
    expect(read).toThrow(
      `application-font-files lists {"src":"a.woff2"}, not a file with a src, a fontWeight and a fontFormat.`,
    );
  });

  it("refuses settings that aren't an object by key", () => {
    const read = () => readInstanceLook("[]");
    expect(read).toThrow(Error);
    expect(read).toThrow("The instance's settings are [], not an object of settings by key.");
  });

  it("takes the opaque #RRGGBBAA Metabase's color picker saves", () => {
    const read = JSON.stringify({ "application-colors": { brand: "#1a6b54ff" } });
    expect(readInstanceLook(read)).toEqual({ brand: "#1A6B54", charts: [], font: null });
  });

  it("reads Metabase's own brand, saved as the setting, as no brand", () => {
    const saved = lookOf({ "application-colors": { brand: "#509ee3" } });
    expect(saved).toEqual(look);
  });

  it("refuses a read whose settings an environment variable hides, and asks for what it holds", () => {
    const hidden = JSON.stringify({ "application-font": "Inter", env: ["MB_APPLICATION_COLORS"] });
    const read = () => readInstanceLook(hidden);
    expect(read).toThrow(Error);
    expect(read).toThrow(
      `The instance sets its look with MB_APPLICATION_COLORS, an environment variable whose value Metabase never shows. Ask the user for what it holds (the brand's colors, the font or its files) and pass the read again with that setting in place of its "env" entry, as "application-colors":{"brand":"#1A6B54"} for the colors, so the settings the read shows stay; or pass --instance none for Metabase's look and say so in your final message.`,
    );
  });

  it("reads an empty env as no hidden setting", () => {
    expect(readInstanceLook(JSON.stringify({ "application-font": "Inter", env: [] }))).toEqual(
      readInstanceLook(JSON.stringify({ "application-font": "Inter" })),
    );
  });

  it("refuses a read that holds none of the settings, as a refused or failed mb setting list gives", () => {
    const read = () => readInstanceLook(JSON.stringify({ env: [] }));
    expect(read).toThrow(Error);
    expect(read).toThrow(
      "The read holds none of application-colors, application-font and application-font-files, so mb setting list was refused or failed: it needs an admin profile. Read again with one, or pass --instance none for Metabase's look and say in your final message that the app has Metabase's look.",
    );
  });

  it("refuses an env that is not a list of variable names", () => {
    const reads = ["MB_APPLICATION_COLORS", {}, [null]].map(
      (env) => () => readInstanceLook(JSON.stringify({ "application-font": "Inter", env })),
    );
    for (const read of reads) {
      expect(read).toThrow(Error);
    }
    expect(reads[0]).toThrow('env is "MB_APPLICATION_COLORS", not a list of variable names.');
    expect(reads[1]).toThrow("env is {}, not a list of variable names.");
    expect(reads[2]).toThrow("env is [null], not a list of variable names.");
  });

  it("is the read data-app-ui's skill hands the agent", () => {
    expect(readFileSync(UI_SKILL, "utf8")).toContain(`\`${INSTANCE_READ}\``);
  });
});

describe("the brief's own lines", () => {
  it("keep on the Instance line only the settings the brief reads, and read the look back from it", () => {
    const read = JSON.stringify({
      "application-colors": { brand: "#FFCC00" },
      "application-font": "Inter",
      "site-name": "Acme",
      env: [],
    });
    const line = instanceLine(read);
    expect({ line, look: instanceOf(`# Brief\n${line}\n`) }).toEqual({
      line: 'Instance: {"application-colors":{"brand":"#FFCC00"},"application-font":"Inter","env":[]}',
      look: readInstanceLook(read),
    });
  });

  it("reads a #RRGGBB brand and refuses a name", () => {
    expect(readBrand(" #7c3aed ")).toBe("#7C3AED");
    expect(() => readBrand("violet")).toThrow(Error);
    expect(() => readBrand("violet")).toThrow(
      'The brand is "violet", not a color in hex such as #1A6B54.',
    );
  });

  it("reads the brand back from its line", () => {
    expect(brandOf(`# Brief\n${brandLine("#7C3AED")}\n`)).toBe("#7C3AED");
  });

  it("reads no brand from a brief without a Brand line", () => {
    expect(brandOf("# Brief\n")).toBeNull();
  });

  it("keeps a read that spans lines on one Instance line, and reads it back", () => {
    const read = '{\n  "application-colors": { "brand": "#FFCC00" }\n}';
    const line = instanceLine(read);
    expect({ line, look: instanceOf(`# Brief\n${line}\n`) }).toEqual({
      line: 'Instance: {"application-colors":{"brand":"#FFCC00"}}',
      look: { brand: "#FFCC00", charts: [], font: null },
    });
  });

  it("refuses a brief that has lost its Instance line", () => {
    const lost = () => instanceOf("# Brief\n- Instance: none\n");
    expect(lost).toThrow(Error);
    expect(lost).toThrow("The brief has no Instance: line.");
  });
});
