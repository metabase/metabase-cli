import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { isFileNotFoundError } from "@metabase/client";
import { LineCounter, parse, YAMLParseError } from "yaml";
import { z } from "zod";

import { StageError } from "./stage";

const DB_SHAPE =
  'db must be a list of "<name>=<reference>" strings (for example: db: ["Warehouse=env:WAREHOUSE_URL"])';

// What a flag sets, by the flag's name, and what `--config <file>` may set the same way. A field
// the schema does not name, such as `password`, `token`, `api_key` or `url`, exits 2: no field
// takes a secret value.
export const Settings = z.strictObject({
  // YAML reads `metabase: 1.65` as a number, which `--metabase` then refuses as a floating release.
  metabase: z.union([z.string(), z.number().transform(String)]).optional(),
  jar: z.string().optional(),
  sha256: z.string().optional(),
  content: z.string().optional(),
  "boot-timeout": z.string().optional(),
  // `<name>=<secret reference>` entries, as `--db` takes them; a reference is safe to commit. A map,
  // which people write first, is refused with the list it should be.
  db: z.array(z.string({ error: DB_SHAPE }), { error: DB_SHAPE }).optional(),
});
export type Settings = z.infer<typeof Settings>;

const PROTO_KEY = "__proto__";

// The settings that name a jar. A flag naming one replaces all of the file's, so `--jar` with
// `--sha256` overrides a file's `metabase`.
const JAR_SETTINGS = ["metabase", "jar", "sha256"] as const;

// The file's settings with the flags laid over them: a flag always wins.
export async function withConfig(file: string | null, flags: Settings): Promise<Settings> {
  if (file === null) {
    return flags;
  }
  const config = await readConfig(file);
  const flagsNameJar = JAR_SETTINGS.some((setting) => flags[setting] !== undefined);
  const kept = flagsNameJar ? withoutJar(config) : config;
  return { ...kept, ...flags };
}

function withoutJar({
  metabase: _metabase,
  jar: _jar,
  sha256: _sha256,
  ...rest
}: Settings): Settings {
  return rest;
}

// The file named, and only that one: mb-env never looks for a config of its own accord. A `jar`
// path in it is relative to the file.
async function readConfig(file: string): Promise<Settings> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (isFileNotFoundError(error)) {
      throw new StageError("usage", `no config file at ${file}`, { cause: error });
    }
    throw error;
  }
  return parseConfig(text, file);
}

// The settings `text`, the contents of `file`, holds. A refusal names fields and places, never the
// file's text, which may hold a secret on the very line that broke.
export function parseConfig(text: string, file: string): Settings {
  const lineCounter = new LineCounter();
  let raw: unknown;
  try {
    // The parser's messages quote the source unless `prettyErrors` is off, and some quote it even
    // then; at its default log level it writes its warnings, an unknown tag's name among them, to
    // stderr.
    raw = parse(text, { prettyErrors: false, lineCounter, logLevel: "error" });
  } catch (error) {
    throw new StageError("usage", `${file} is not YAML: ${yamlFault(error, lineCounter)}`);
  }
  // Zod's strict check passes a `__proto__` key over, and YAML reads it as a key like any other.
  if (typeof raw === "object" && raw !== null && Object.hasOwn(raw, PROTO_KEY)) {
    throw new StageError(
      "usage",
      `${file} is not an mb-env config: ✖ Unrecognized key: "${PROTO_KEY}"`,
    );
  }
  const parsed = Settings.safeParse(raw);
  if (!parsed.success) {
    throw new StageError(
      "usage",
      `${file} is not an mb-env config: ${oneLine(z.prettifyError(parsed.error))}`,
    );
  }
  const { jar } = parsed.data;
  return jar === undefined ? parsed.data : { ...parsed.data, jar: resolve(dirname(file), jar) };
}

// What broke and where. An error the parser does not place, such as an alias that names no anchor,
// is named by its kind alone: its message quotes the file.
function yamlFault(error: unknown, lineCounter: LineCounter): string {
  if (error instanceof YAMLParseError) {
    const { line, col } = lineCounter.linePos(error.pos[0]);
    return `${error.code} at line ${String(line)}, column ${String(col)}`;
  }
  return error instanceof Error ? error.name : "an error mb-env does not name";
}

// Zod's account of the issues, which names fields and never values, on the one line a usage error
// takes.
function oneLine(text: string): string {
  return text
    .split("\n")
    .map((line) => line.trim())
    .join(" ");
}
