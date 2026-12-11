import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { errorMessage, isFileNotFoundError } from "@metabase/client";
import { parse } from "yaml";
import { z } from "zod";

import { StageError } from "./stage";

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
  // `<name>=<secret reference>` entries, as `--db` will take them; a reference is safe to commit.
  db: z.array(z.string()).optional(),
});
export type Settings = z.infer<typeof Settings>;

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
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    throw new StageError("usage", `${file} is not YAML: ${errorMessage(error)}`, { cause: error });
  }
  const parsed = Settings.safeParse(raw);
  if (!parsed.success) {
    throw new StageError(
      "usage",
      `${file} is not an mb-env config:\n${z.prettifyError(parsed.error)}`,
    );
  }
  const { jar } = parsed.data;
  return jar === undefined ? parsed.data : { ...parsed.data, jar: resolve(dirname(file), jar) };
}
