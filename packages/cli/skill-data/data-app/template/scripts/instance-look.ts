// The look `npm run brief` writes into src/look.ts: the instance's whitelabel colors and font, read
// once and handed in as `--instance`, with Metabase's own wherever the instance sets none. The
// look is the instance's, never the app's to pick, and `npm run check:design` holds src/look.ts to
// it.
import {
  CUSTOM_FONT_FAMILY,
  FONT_STACK,
  METABASE_CHARTS,
  METABASE_FONT,
  METABASE_LOOK,
  familiesOf,
} from "../src/kit/palette";
import type { FontFile, LookSeeds } from "../src/kit/palette";

const COLORS_SETTING = "application-colors";
const FONT_SETTING = "application-font";
const FONT_FILES_SETTING = "application-font-files";
// What `--instance` takes where the instance's settings can't be read: Metabase's own look.
export const NO_INSTANCE = "none";
// The read `--instance` hands in, every setting in one go. A refused read leaves its key out.
export const INSTANCE_READ = `"$(for k in ${COLORS_SETTING} ${FONT_SETTING} ${FONT_FILES_SETTING}; do mb setting get "$k" --profile <name> --json; done | jq -sc 'map({(.key): .value}) | add')"`;
// BRIEF.md's line that keeps the read src/look.ts is written from.
const INSTANCE_LABEL = "Instance:";
const INSTANCE_NAME = "Instance";
// The setting's chart colors. Its `-light` and `-dark` keys are tints Metabase derives from them.
const CHART_COLOR_KEYS = [
  "accent0",
  "accent1",
  "accent2",
  "accent3",
  "accent4",
  "accent5",
  "accent6",
  "accent7",
] as const;
const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

// The colors and font the instance sets: null, or no chart colors, where it sets none. `slots`
// keeps each chart color in its own slot, null where the instance leaves it unset.
export interface InstanceLook {
  brand: string | null;
  charts: string[];
  slots: (string | null)[];
  font: InstanceFont | null;
}

// A font Metabase ships, by name, with no files; or the instance's own files, which Metabase
// declares under "Custom".
interface InstanceFont {
  family: string;
  files: FontFile[];
}

type InstanceColors = Pick<InstanceLook, "brand" | "charts" | "slots">;

const NO_COLORS: InstanceColors = {
  brand: null,
  charts: [],
  slots: CHART_COLOR_KEYS.map(() => null),
};
const NO_INSTANCE_LOOK: InstanceLook = { ...NO_COLORS, font: null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// `--instance`: `none`, or JSON mapping each setting to its value as `mb setting get <key> --json`
// gives it. A setting left out, or `null`, is one the instance doesn't set.
export function readInstanceLook(argument: string): InstanceLook {
  if (argument === NO_INSTANCE) {
    return NO_INSTANCE_LOOK;
  }
  const value: unknown = JSON.parse(argument);
  if (value === null) {
    return NO_INSTANCE_LOOK;
  }
  if (!isRecord(value)) {
    throw new Error(`The instance's settings are ${argument}, not an object of settings by key.`);
  }
  return {
    ...readColors(value[COLORS_SETTING]),
    font: readFont(value[FONT_SETTING], value[FONT_FILES_SETTING]),
  };
}

function asHex(key: string, value: unknown): string {
  const digits = typeof value === "string" ? HEX_COLOR.exec(value.trim())?.[1] : undefined;
  if (digits === undefined) {
    throw new Error(`${COLORS_SETTING}' ${key} is ${JSON.stringify(value)}, not a #RRGGBB color.`);
  }
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
  return `#${full.toUpperCase()}`;
}

function readColors(value: unknown): InstanceColors {
  if (value === undefined || value === null) {
    return NO_COLORS;
  }
  if (!isRecord(value)) {
    throw new Error(`${COLORS_SETTING} is ${JSON.stringify(value)}, not an object of colors.`);
  }
  const set = (key: string) => value[key] !== undefined && value[key] !== null;
  const slots = CHART_COLOR_KEYS.map((key) => (set(key) ? asHex(key, value[key]) : null));
  return {
    brand: set("brand") ? asHex("brand", value["brand"]) : null,
    charts: slots.filter((slot) => slot !== null),
    slots,
  };
}

// The instance's own font files win over its `application-font`, as in Metabase, which reads an
// empty list of files as none.
function readFont(name: unknown, files: unknown): InstanceFont | null {
  const fontFiles = readFontFiles(files);
  if (fontFiles.length > 0) {
    return { family: CUSTOM_FONT_FAMILY, files: fontFiles };
  }
  if (name === undefined || name === null || name === METABASE_FONT) {
    return null;
  }
  if (typeof name !== "string" || name.trim() === "") {
    throw new Error(`${FONT_SETTING} is ${JSON.stringify(name)}, not a font's name.`);
  }
  return { family: name, files: [] };
}

function readFontFiles(value: unknown): FontFile[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error(`${FONT_FILES_SETTING} is ${JSON.stringify(value)}, not a list of font files.`);
  }
  return value.map((file: unknown) => {
    if (!isFontFile(file)) {
      throw new Error(
        `${FONT_FILES_SETTING} lists ${JSON.stringify(file)}, not a file with a src, a fontWeight and a fontFormat.`,
      );
    }
    return { src: file.src, fontWeight: file.fontWeight, fontFormat: file.fontFormat };
  });
}

function isFontFile(value: unknown): value is FontFile {
  return (
    isRecord(value) &&
    typeof value["src"] === "string" &&
    value["src"] !== "" &&
    typeof value["fontWeight"] === "number" &&
    typeof value["fontFormat"] === "string" &&
    value["fontFormat"] !== ""
  );
}

// The look the instance gives the app. Its brand is the accent, the button and the mark, kept as it
// is wherever it fills a shape under its own ink; tokens.ts deepens it only for text and thin
// lines. The series is the brand, then the instance's chart colors in order, then Metabase's for
// the slots left. Whatever the instance leaves unset is Metabase's own.
export function lookFromInstance({ brand, charts, slots, font }: InstanceLook): LookSeeds {
  const setsNone = brand === null && charts.length === 0 && font === null;
  const series = [brand ?? METABASE_LOOK.accent, ...charts, ...METABASE_CHARTS];
  return {
    ...METABASE_LOOK,
    ...(brand === null ? {} : { accent: brand, accentInk: brand, primary: brand }),
    name: setsNone ? METABASE_LOOK.name : INSTANCE_NAME,
    charts: [...new Set(series)].slice(0, METABASE_CHARTS.length),
    families: familiesOf(slots),
    font: font === null ? FONT_STACK : `${JSON.stringify(font.family)}, ${FONT_STACK}`,
    fontFiles: font === null ? [] : font.files,
  };
}

// The text of src/look.ts.
export function lookSource(look: LookSeeds): string {
  return [
    "// Written by `npm run brief` from the instance's whitelabel colors and font, as BRIEF.md's",
    "// Instance line keeps them, with Metabase's own wherever the instance sets none. Never edit it:",
    "// `npm run check:design` fails a look that differs, and src/kit/tokens.ts derives the rest.",
    'import type { LookSeeds } from "./kit/palette";',
    "",
    `export const look: LookSeeds = ${JSON.stringify(look, null, 2)};`,
    "",
  ].join("\n");
}

// BRIEF.md's Instance line: the read as one line of JSON, or `none`.
export function instanceLine(argument: string): string {
  const read = argument === NO_INSTANCE ? NO_INSTANCE : JSON.stringify(JSON.parse(argument));
  return `${INSTANCE_LABEL} ${read}`;
}

// The read BRIEF.md's Instance line keeps; none where the brief has no such line.
export function instanceOf(brief: string | null): InstanceLook {
  const line = brief?.split("\n").find((candidate) => candidate.startsWith(INSTANCE_LABEL));
  return line === undefined
    ? NO_INSTANCE_LOOK
    : readInstanceLook(line.slice(INSTANCE_LABEL.length).trim());
}
