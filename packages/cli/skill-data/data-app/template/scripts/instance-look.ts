import {
  CUSTOM_FONT_FAMILY,
  FONT_STACK,
  METABASE_BRAND,
  METABASE_CHARTS,
  METABASE_FONT,
} from "../src/kit/palette";
import type { FontFile, Look } from "../src/kit/palette";
import { breakoutShades, parseHex } from "../src/kit/color";

const COLORS_SETTING = "application-colors";
const FONT_SETTING = "application-font";
const FONT_FILES_SETTING = "application-font-files";
export const NO_INSTANCE = "none";
// The read's key for the environment variables that set any of the settings: Metabase shows no value
// set by one.
const ENV_KEY = "env";
// The read `--instance` hands in, every setting in one go: each setting's value by its key, and
// under `env` the variables that hide one. A refused read leaves every key out.
export const INSTANCE_READ = `"$(mb setting list --profile <name> --json --max-bytes 0 | jq -sc '[.[].data[]? | select(.key | IN("${COLORS_SETTING}", "${FONT_SETTING}", "${FONT_FILES_SETTING}"))] | (map(select(.is_env_setting | not) | {(.key): .value}) | add) + {${ENV_KEY}: map(select(.is_env_setting) | .env_name)}')"`;
const INSTANCE_LABEL = "Instance:";
const BRAND_LABEL = "Brand:";
const FAMILIES_LABEL = "Families:";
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
// Metabase's color picker saves `#RRGGBB`, or `#RRGGBBAA` with an opaque alpha.
const HEX_COLOR = /^#([0-9a-f]{6})(?:ff)?$/i;
const SHIPPED_STYLES = [
  ["Regular", 400],
  ["Bold", 700],
] as const;

interface InstanceLook {
  brand: string | null;
  charts: string[];
  font: InstanceFont | null;
}

// A font Metabase ships, with the files Metabase 65 serves for it; or the instance's own files,
// which Metabase declares under "Custom".
interface InstanceFont {
  family: string;
  files: FontFile[];
}

type InstanceColors = Pick<InstanceLook, "brand" | "charts">;

const NO_COLORS: InstanceColors = { brand: null, charts: [] };
const NO_INSTANCE_LOOK: InstanceLook = { ...NO_COLORS, font: null };

// The settings the brief reads, as the read hands them in. Any other key the read carries is left
// out, so BRIEF.md, which the release commits, holds no other setting's value.
interface InstanceSettings {
  [COLORS_SETTING]: unknown;
  [FONT_SETTING]: unknown;
  [FONT_FILES_SETTING]: unknown;
  [ENV_KEY]: unknown;
}

// A JSON object's fields by key, or null for any other value.
function fieldsOf(value: unknown): Map<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return new Map<string, unknown>(Object.entries(value));
}

function readSettings(argument: string): InstanceSettings {
  const fields = fieldsOf(JSON.parse(argument));
  if (fields === null) {
    throw new Error(`The instance's settings are ${argument}, not an object of settings by key.`);
  }
  return {
    [COLORS_SETTING]: fields.get(COLORS_SETTING),
    [FONT_SETTING]: fields.get(FONT_SETTING),
    [FONT_FILES_SETTING]: fields.get(FONT_FILES_SETTING),
    [ENV_KEY]: fields.get(ENV_KEY),
  };
}

function hiddenBy(env: unknown): string[] {
  if (env === undefined) {
    return [];
  }
  if (!Array.isArray(env) || !env.every((name): name is string => typeof name === "string")) {
    throw new Error(`${ENV_KEY} is ${JSON.stringify(env)}, not a list of variable names.`);
  }
  return env;
}

// `--instance`: `none`, or JSON mapping each setting to its value as `mb setting list --json` gives
// it, `null` for one the instance doesn't set. A read with none of them is refused: `mb` was refused
// or failed, and Metabase's look in the instance's place would pass for it. So is one an
// environment variable sets: its value is hidden.
export function readInstanceLook(argument: string): InstanceLook {
  if (argument === NO_INSTANCE) {
    return NO_INSTANCE_LOOK;
  }
  const settings = readSettings(argument);
  const hidden = hiddenBy(settings[ENV_KEY]);
  if (hidden.length > 0) {
    throw new Error(
      `The instance sets its look with ${hidden.join(", ")}, an environment variable whose value Metabase never shows. Ask the user for what it holds (the brand's colors, the font or its files) and pass the read again with that setting in place of its "${ENV_KEY}" entry, as "${COLORS_SETTING}":{"brand":"#1A6B54"} for the colors, so the settings the read shows stay; or pass --instance ${NO_INSTANCE} for Metabase's look and say so in your final message.`,
    );
  }
  const read = [settings[COLORS_SETTING], settings[FONT_SETTING], settings[FONT_FILES_SETTING]];
  if (read.every((value) => value === undefined)) {
    throw new Error(
      `The read holds none of ${COLORS_SETTING}, ${FONT_SETTING} and ${FONT_FILES_SETTING}, so mb setting list was refused or failed: it needs an admin profile. Read again with one, or pass --instance ${NO_INSTANCE} for Metabase's look and say in your final message that the app has Metabase's look.`,
    );
  }
  return {
    ...readColors(settings[COLORS_SETTING]),
    font: readFont(settings[FONT_SETTING], settings[FONT_FILES_SETTING]),
  };
}

function asHex(value: unknown, what: string): string {
  const digits = typeof value === "string" ? HEX_COLOR.exec(value.trim())?.[1] : undefined;
  if (digits === undefined) {
    throw new Error(`${what} is ${JSON.stringify(value)}, not a color in hex such as #1A6B54.`);
  }
  return `#${digits.toUpperCase()}`;
}

export function readBrand(argument: string): string {
  return asHex(argument, "The brand");
}

function readColors(value: unknown): InstanceColors {
  if (value === undefined || value === null) {
    return NO_COLORS;
  }
  const colors = fieldsOf(value);
  if (colors === null) {
    throw new Error(`${COLORS_SETTING} is ${JSON.stringify(value)}, not an object of colors.`);
  }
  const set = (key: string) => colors.get(key) !== undefined && colors.get(key) !== null;
  const color = (key: string) => asHex(colors.get(key), `${COLORS_SETTING}'s ${key}`);
  const slots = CHART_COLOR_KEYS.map((key) => (set(key) ? color(key) : null));
  // A slot the instance leaves unset keeps Metabase's color, so each color the instance sets draws
  // in the slot it gave it, as on the instance's own dashboards.
  const charts = METABASE_CHARTS.map((metabase, index) => slots[index] ?? metabase);
  const brand = set("brand") ? color("brand") : null;
  return {
    // Metabase's own brand, saved as the setting, is no brand: the instance draws Metabase's look.
    brand: brand === METABASE_BRAND ? null : brand,
    charts: slots.some((slot) => slot !== null) ? charts : [],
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
  return { family: name, files: shippedFontFiles(name) };
}

// Metabase 65 serves each font it ships but Lato as
// `app/fonts/<Font_Name>/<FontName>-<Style>.woff2`, and every one but Slabo 27px in bold. Metabase
// 66 and later serve them elsewhere, under hashed names, and the SDK declares them in the app's
// page, so there that declaration draws instead.
function shippedFontFiles(name: string): FontFile[] {
  const styles = name === "Slabo 27px" ? SHIPPED_STYLES.slice(0, 1) : SHIPPED_STYLES;
  return styles.map(([style, fontWeight]) => ({
    src: `app/fonts/${name.replace(/ /g, "_")}/${name.replace(/ /g, "")}-${style}.woff2`,
    fontWeight,
    fontFormat: "woff2",
  }));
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
  const fields = fieldsOf(value);
  if (fields === null) {
    return false;
  }
  const [src, fontWeight, fontFormat] = [
    fields.get("src"),
    fields.get("fontWeight"),
    fields.get("fontFormat"),
  ];
  const hasSource = typeof src === "string" && src !== "";
  const hasWeight = typeof fontWeight === "number";
  const hasFormat = typeof fontFormat === "string" && fontFormat !== "";
  return hasSource && hasWeight && hasFormat;
}

// The names a hue goes by, each up to the HSL hue (degrees) where the next starts: Metabase's own
// chart colors read blue, green, purple, red, yellow, orange, teal and indigo.
const HUE_NAMES: readonly (readonly [number, string])[] = [
  [12, "red"],
  [33, "orange"],
  [44, "amber"],
  [65, "yellow"],
  [85, "lime"],
  [160, "green"],
  [195, "teal"],
  [225, "blue"],
  [255, "indigo"],
  [270, "violet"],
  [300, "purple"],
  [330, "magenta"],
  [350, "pink"],
  [360, "red"],
];
// Channels closer than this read grey; a red, orange or amber whose brightest channel is under
// BROWN_MAX reads brown.
const GREY_SPREAD = 20;
const BROWN_MAX = 150;
const BROWN_UP_TO = 44;

function hueName(color: string): string {
  const [red, green, blue] = parseHex(color);
  const max = Math.max(red, green, blue);
  const spread = max - Math.min(red, green, blue);
  if (spread < GREY_SPREAD) {
    return "grey";
  }
  const sector =
    max === red
      ? (green - blue) / spread
      : max === green
        ? 2 + (blue - red) / spread
        : 4 + (red - green) / spread;
  const hue = (sector * 60 + 360) % 360;
  if (max < BROWN_MAX && hue < BROWN_UP_TO) {
    return "brown";
  }
  return HUE_NAMES.find(([upTo]) => hue < upTo)?.[1] ?? "red";
}

// Each color named by its hue, in order, a later one of a taken hue numbered.
export function familiesOf(colors: readonly string[]): Record<string, string> {
  const families: Record<string, string> = {};
  for (const color of colors) {
    const hue = hueName(color);
    let name = hue;
    for (let count = 2; families[name] !== undefined; count += 1) {
      name = `${hue}-${count}`;
    }
    families[name] = color;
  }
  return families;
}

export function lookFromInstance(
  { brand: instanceBrand, charts, font }: InstanceLook,
  requested: string | null,
): Look {
  const brand = requested ?? instanceBrand;
  // Where the instance sets chart colors, they are the series. Where it sets none, Metabase's own
  // dashboards keep Metabase's series whatever the brand; the app leads with the brand instead.
  const led = [...new Set([brand ?? METABASE_BRAND, ...METABASE_CHARTS])];
  const mixed = charts.length > 0 ? charts : led.slice(0, METABASE_CHARTS.length);
  const hues = [
    ...new Set([...(requested === null ? [] : [requested]), ...charts, ...METABASE_CHARTS]),
  ];
  return {
    brand,
    charts: mixed,
    breakout: requested !== null && charts.length === 0 ? breakoutShades(requested) : mixed,
    families: familiesOf(hues.slice(0, METABASE_CHARTS.length)),
    font: font === null ? FONT_STACK : `${JSON.stringify(font.family)}, ${FONT_STACK}`,
    fontFamily: font === null ? METABASE_FONT : font.family,
    fontFiles: font === null ? [] : font.files,
  };
}

export function lookSource(look: Look): string {
  return [
    "// Written by `npm run brief` from the instance's whitelabel colors and font, as BRIEF.md's",
    "// Instance line keeps them, with Metabase's own wherever the instance sets none. Never edit it:",
    "// src/kit/tokens.ts derives the rest.",
    'import type { Look } from "./kit/palette";',
    "",
    `export const look = ${JSON.stringify(look, null, 2)} as const satisfies Look;`,
    "",
  ].join("\n");
}

// BRIEF.md's Look line and what `npm run brief` reports: the look's name and its accent, which is
// the brand where there is one and Metabase's own where there is none.
export function lookPhrase({ brand }: Look): string {
  return brand === null ? `Metabase, accent ${METABASE_BRAND}` : `Instance, accent ${brand}`;
}

export function instanceLine(argument: string): string {
  const read = argument === NO_INSTANCE ? NO_INSTANCE : JSON.stringify(readSettings(argument));
  return `${INSTANCE_LABEL} ${read}`;
}

export function brandLine(brand: string): string {
  return `${BRAND_LABEL} ${brand}`;
}

export function familiesLine(look: Look): string {
  const named = Object.entries(look.families).map(([name, color]) => `${name} ${color}`);
  return `${FAMILIES_LABEL} ${named.join(", ")}`;
}

function briefValue(brief: string, label: string): string | null {
  const line = brief.split("\n").find((candidate) => candidate.startsWith(label));
  return line === undefined ? null : line.slice(label.length).trim();
}

// A brief with no Instance line has lost its record of the read, where `Instance: none` is a choice.
export function instanceOf(brief: string): InstanceLook {
  const read = briefValue(brief, INSTANCE_LABEL);
  if (read === null) {
    throw new Error(`The brief has no ${INSTANCE_LABEL} line.`);
  }
  return readInstanceLook(read);
}

export function brandOf(brief: string): string | null {
  const brand = briefValue(brief, BRAND_LABEL);
  return brand === null ? null : readBrand(brand);
}
