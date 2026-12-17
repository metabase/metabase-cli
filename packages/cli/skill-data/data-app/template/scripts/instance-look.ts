// The look `npm run brief` writes into src/look.ts: the instance's whitelabel colors and font, read
// once and handed in as `--instance`, with Metabase's own wherever the instance sets none, and the
// brand a request names, `--brand`, laid on top. The look is the instance's, never the app's to
// pick.
import {
  CUSTOM_FONT_FAMILY,
  FONT_STACK,
  METABASE_CHARTS,
  METABASE_FONT,
  METABASE_LOOK,
} from "../src/kit/palette";
import type { FontFile, LookSeeds } from "../src/kit/palette";
import { breakoutShades } from "../src/kit/tokens";

const COLORS_SETTING = "application-colors";
const FONT_SETTING = "application-font";
const FONT_FILES_SETTING = "application-font-files";
// What `--instance` takes where the instance's settings can't be read: Metabase's own look.
export const NO_INSTANCE = "none";
// The read's key for the environment variables that set any of the settings: Metabase shows no value
// set by one.
const ENV_KEY = "env";
// The read `--instance` hands in, every setting in one go: each setting's value by its key, and
// under `env` the variables that hide one. A refused read leaves every key out.
export const INSTANCE_READ = `"$(mb setting list --profile <name> --json --max-bytes 0 | jq -sc '[.[].data[]? | select(.key | IN("${COLORS_SETTING}", "${FONT_SETTING}", "${FONT_FILES_SETTING}"))] | (map(select(.is_env_setting | not) | {(.key): .value}) | add) + {${ENV_KEY}: map(select(.is_env_setting) | .env_name)}')"`;
// BRIEF.md's lines that keep the read src/look.ts is written from, and the brand a request names.
const INSTANCE_LABEL = "Instance:";
const BRAND_LABEL = "Brand:";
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
// Metabase's color picker saves `#RRGGBBAA`, always opaque.
const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB_DIGITS = 6;
const OPAQUE = "ff";

// The colors and font the instance sets: null, or no chart colors, where it sets none.
export interface InstanceLook {
  brand: string | null;
  charts: string[];
  font: InstanceFont | null;
}

// A font Metabase ships, by name, with no files; or the instance's own files, which Metabase
// declares under "Custom".
interface InstanceFont {
  family: string;
  files: FontFile[];
}

type InstanceColors = Pick<InstanceLook, "brand" | "charts">;

const NO_COLORS: InstanceColors = { brand: null, charts: [] };
const NO_INSTANCE_LOOK: InstanceLook = { ...NO_COLORS, font: null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// `--instance`: `none`, or JSON mapping each setting to its value as `mb setting list --json` gives
// it. A setting left out, or `null`, is one the instance doesn't set. One an environment variable
// sets is refused: its value is hidden, and Metabase's look in its place would pass for the
// instance's.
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
  const hidden = readEnv(value[ENV_KEY]);
  if (hidden.length > 0) {
    throw new Error(
      `The instance sets its look with ${hidden.join(", ")}, an environment variable whose value Metabase never shows. Ask the user for the brand's colors and pass them in place of the read, as --instance '{"${COLORS_SETTING}":{"brand":"#RRGGBB"}}', or pass --instance ${NO_INSTANCE} for Metabase's look and say so in your final message.`,
    );
  }
  return {
    ...readColors(value[COLORS_SETTING]),
    font: readFont(value[FONT_SETTING], value[FONT_FILES_SETTING]),
  };
}

function readEnv(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  const names = Array.isArray(value)
    ? value.filter((name: unknown): name is string => typeof name === "string")
    : [];
  if (!Array.isArray(value) || names.length !== value.length) {
    throw new Error(`The read's ${ENV_KEY} is ${JSON.stringify(value)}, not a list of names.`);
  }
  return names;
}

// The hex digits of a #RGB, #RRGGBB or #RRGGBBAA color, or null where `value` is none.
function hexDigits(value: unknown): string | null {
  const digits = typeof value === "string" ? HEX_COLOR.exec(value.trim())?.[1] : undefined;
  return digits ?? null;
}

function fullHex(digits: string): string {
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
  return `#${full.toUpperCase()}`;
}

function asHex(key: string, value: unknown): string {
  const hex = hexDigits(value);
  if (hex === null) {
    throw new Error(`${COLORS_SETTING}' ${key} is ${JSON.stringify(value)}, not a #RRGGBB color.`);
  }
  const digits = hex.slice(0, RGB_DIGITS);
  const alpha = hex.slice(RGB_DIGITS);
  if (alpha !== "" && alpha.toLowerCase() !== OPAQUE) {
    throw new Error(
      `${COLORS_SETTING}' ${key} is ${JSON.stringify(value)}, a see-through color: Metabase saves its colors opaque.`,
    );
  }
  return fullHex(digits);
}

// `--brand`: the one color a request names, as #RRGGBB.
export function readBrand(argument: string): string {
  const digits = hexDigits(argument);
  if (digits === null || digits.length > RGB_DIGITS) {
    throw new Error(`The brand is ${JSON.stringify(argument)}, not a #RRGGBB color.`);
  }
  return fullHex(digits);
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

// The look the instance gives the app, with the brand a request names laid on top. The brand is
// the accent, the button and the mark, kept as it is wherever it fills a shape under its own ink;
// tokens.ts deepens it only for text and thin lines. The series is the brand, then the instance's
// chart colors in order, then Metabase's for the slots left; a requested brand never changes them.
// A breakout takes the requested brand's shades where the instance sets no chart colors of its own,
// which win wherever it does. Whatever the instance leaves unset is Metabase's own.
export function lookFromInstance(
  { brand: instanceBrand, charts, font }: InstanceLook,
  requested: string | null,
): LookSeeds {
  const brand = requested ?? instanceBrand;
  const setsNone = brand === null && charts.length === 0 && font === null;
  const series = [brand ?? METABASE_LOOK.accent, ...charts, ...METABASE_CHARTS];
  const mixed = [...new Set(series)].slice(0, METABASE_CHARTS.length);
  const shaded = requested !== null && charts.length === 0;
  return {
    ...METABASE_LOOK,
    ...(brand === null ? {} : { accent: brand, accentInk: brand, primary: brand }),
    name: setsNone ? METABASE_LOOK.name : INSTANCE_NAME,
    charts: mixed,
    breakout: shaded ? breakoutShades(requested) : mixed,
    font: font === null ? FONT_STACK : `${JSON.stringify(font.family)}, ${FONT_STACK}`,
    fontFiles: font === null ? [] : font.files,
  };
}

export function lookSource(look: LookSeeds): string {
  return [
    "// Written by `npm run brief` from the instance's whitelabel colors and font, as BRIEF.md's",
    "// Instance line keeps them, with Metabase's own wherever the instance sets none. Never edit it:",
    "// src/kit/tokens.ts derives the rest.",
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

// BRIEF.md's Brand line: the brand the request names.
export function brandLine(brand: string): string {
  return `${BRAND_LABEL} ${brand}`;
}

function briefValue(brief: string | null, label: string): string | null {
  const line = brief?.split("\n").find((candidate) => candidate.startsWith(label));
  return line === undefined ? null : line.slice(label.length).trim();
}

// The read BRIEF.md's Instance line keeps; none where the brief has no such line.
export function instanceOf(brief: string | null): InstanceLook {
  const read = briefValue(brief, INSTANCE_LABEL);
  return read === null ? NO_INSTANCE_LOOK : readInstanceLook(read);
}

// The brand BRIEF.md's Brand line keeps; none where the request named none.
export function brandOf(brief: string | null): string | null {
  const brand = briefValue(brief, BRAND_LABEL);
  return brand === null ? null : readBrand(brand);
}
