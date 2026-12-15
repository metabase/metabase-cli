import type { Stats } from "node:fs";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";

import { z, type ZodType } from "zod";

import { ConfigError, isFileNotFoundError, ValidationError } from "@metabase/client/errors";

import { runProcessBinary } from "./process";
import { parseMetabaseYaml } from "./yaml";

const TAR = "tar";
const YAML_EXTENSION = ".yaml";
// An app's installed packages hold YAML files of their own, and none of the app's content.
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
 * sorted, each once.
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

export interface EntityFile<T> {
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
): Promise<EntityFile<T>[]> {
  const entities: EntityFile<T>[] = [];
  for (const file of await listYamlFiles(paths)) {
    const value = parseMetabaseYaml(await readFile(file, "utf8"), file);
    const meta = parseEntity(value, SerializedEntity, file)["serdes/meta"];
    if (meta.at(-1)?.model === model) {
      entities.push({ file, entity: parseEntity(value, schema, file) });
    }
  }
  return entities;
}

/** The directory a command is run from: the root of the repository whose files it reads. */
export const CURRENT_DIR = ".";

function pathFromRoot(root: string, path: string): string {
  const fromRoot = relative(root, resolve(root, path));
  if (fromRoot === "" || fromRoot.startsWith("..") || isAbsolute(fromRoot)) {
    throw new ConfigError(`${path} is not a file or folder inside ${resolve(root)}`);
  }
  return fromRoot;
}

interface ArchivedFile {
  source: string;
}

/**
 * Of `files`, which an instance answers for an archive of `paths`, those whose `source` is one of
 * the YAML files that `paths`, files or folders inside `root`, name or hold: the entity files that
 * were sent. Any other file of the archive, such as a data app's bundle, is left out. Refuses an
 * answer that names YAML files and none of those sent, as one for an archive made above the root.
 */
export async function entityFilesOf<T extends ArchivedFile>(
  root: string,
  paths: readonly string[],
  files: readonly T[],
): Promise<T[]> {
  const sent = await listYamlFiles(paths.map((path) => join(root, pathFromRoot(root, path))));
  const sentFiles = new Set(sent.map((file) => resolve(file)));
  const answered = files.filter((file) => file.source.endsWith(YAML_EXTENSION));
  const entityFiles = answered.filter((file) => sentFiles.has(resolve(root, file.source)));
  if (entityFiles.length === 0 && answered.length > 0) {
    throw new ConfigError(
      `the instance answered none of the YAML files sent from ${resolve(root)}: run the command from the root of the repository, so that every path starts with a top-level folder of an export, such as collections/`,
    );
  }
  return entityFiles;
}

/**
 * Writes `content` to the file at `path` from `root`, which must lie inside it, unless the file
 * holds it already; says whether it wrote.
 */
export async function rewriteFile(root: string, path: string, content: string): Promise<boolean> {
  const file = join(root, pathFromRoot(root, path));
  if ((await readFile(file, "utf8")) === content) {
    return false;
  }
  await writeFile(file, content, "utf8");
  return true;
}

// macOS tar otherwise adds a `._` file of extended attributes beside each entry.
const TAR_ENV = { ...process.env, COPYFILE_DISABLE: "1" };

/**
 * A `.tgz` of `paths`, files or folders inside `root`, whose entries keep their paths from it, so
 * that an archive made at the root of a repository has the repository's layout. Folders named
 * `node_modules` are left out.
 */
export async function archivePaths(
  root: string,
  paths: readonly string[],
  signal: AbortSignal,
): Promise<Uint8Array> {
  const entries: string[] = [];
  for (const path of paths) {
    const entry = pathFromRoot(root, path);
    await statPath(join(root, entry));
    entries.push(entry);
  }
  const result = await runProcessBinary(
    TAR,
    ["-czf", "-", "--exclude", DEPENDENCIES_DIR, "--", ...entries],
    { cwd: root, env: TAR_ENV, signal },
  );
  if (result.exitCode !== 0) {
    throw new ConfigError(`could not archive ${entries.join(", ")}: ${result.stderr.trim()}`);
  }
  return result.stdout;
}
