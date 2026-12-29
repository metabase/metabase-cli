import type { Stats } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join, sep } from "node:path";

import { z, type ZodType } from "zod";

import { ConfigError, isFileNotFoundError, ValidationError } from "@metabase/client/errors";

import { parseMetabaseYaml } from "./yaml";

const YAML_EXTENSION = ".yaml";
// Installed packages hold YAML files of their own, and never serialized content.
const DEPENDENCIES_DIR = "node_modules";
// An import reads no dotfile as an entity.
const DOTFILE_PREFIX = ".";

// The last entry of `serdes/meta` names the file's own entity; the ones before it, its parents.
const SerializedEntity = z
  .object({ "serdes/meta": z.array(z.object({ model: z.string() }).loose()).min(1) })
  .loose();

async function statPath(path: string): Promise<Stats> {
  try {
    return await stat(path);
  } catch (error) {
    if (isFileNotFoundError(error)) {
      throw new ConfigError(`path not found: ${path}`);
    }
    throw error;
  }
}

async function yamlFilesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries
    .filter((entry) => entry.endsWith(YAML_EXTENSION))
    .filter((entry) => !entry.split(sep).includes(DEPENDENCIES_DIR))
    .filter((entry) => !basename(entry).startsWith(DOTFILE_PREFIX))
    .map((entry) => join(dir, entry));
}

/**
 * The YAML files that `paths` name or, for a directory, hold at any depth but for its dotfiles,
 * sorted, each path once. A file reached under two spellings, such as `a.yaml` and `./a.yaml`, is
 * listed under both.
 */
export async function listYamlFiles(paths: readonly string[]): Promise<string[]> {
  const files = new Set<string>();
  for (const path of paths) {
    const found = (await statPath(path)).isDirectory() ? await yamlFilesUnder(path) : [path];
    for (const file of found) {
      files.add(file);
    }
  }
  return [...files].toSorted();
}

/** `value`, an entity read from the file `source`, as `schema` reads it; refused naming the file. */
export function parseEntity<T>(value: unknown, schema: ZodType<T>, source: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(`${source}: value did not match expected schema`, {
      source,
      zodIssues: parsed.error.issues,
    });
  }
  return parsed.data;
}

export interface ParsedEntityFile<T> {
  file: string;
  entity: T;
}

/**
 * The `model` entities of the YAML files that `paths` name or hold, each read by `schema` and
 * kept with its file. A file of another model is left out; one that holds no serialized entity is
 * refused.
 */
export async function readEntities<T>(
  paths: readonly string[],
  model: string,
  schema: ZodType<T>,
): Promise<ParsedEntityFile<T>[]> {
  const entities: ParsedEntityFile<T>[] = [];
  for (const file of await listYamlFiles(paths)) {
    const value = parseMetabaseYaml(await readFile(file, "utf8"), file);
    const meta = parseEntity(value, SerializedEntity, file)["serdes/meta"];
    if (meta.at(-1)?.model === model) {
      entities.push({ file, entity: parseEntity(value, schema, file) });
    }
  }
  return entities;
}
