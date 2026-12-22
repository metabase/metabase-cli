import { constants, realpathSync, statSync, type Stats } from "node:fs";
import {
  access,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { glob } from "tinyglobby";
import { z, type ZodType } from "zod";

import type { SerializationEntityFilePatterns } from "@metabase/client/domain/serialization";
import {
  ConfigError,
  errorMessage,
  isFileNotFoundError,
  ValidationError,
} from "@metabase/client/errors";

import { CodedConfigError } from "./coded-config-error";
import { runProcessBinary } from "./process";
import { parseMetabaseYaml } from "./yaml";

const TAR = "tar";
// Installed packages hold YAML files of their own, and never serialized content.
const DEPENDENCIES_DIR = "node_modules";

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

const YAML_EXTENSION = ".yaml";
// An import reads no dotfile as an entity.
const DOTFILE_PREFIX = ".";

// The last entry of `serdes/meta` names the file's own entity; the ones before it, its parents.
const SerializedEntity = z
  .object({ "serdes/meta": z.array(z.object({ model: z.string() }).loose()).min(1) })
  .loose();

/** Whether `document` names its model in `serdes/meta`, as every entity file an export writes does. */
export function isSerializedEntity(document: unknown): boolean {
  return SerializedEntity.safeParse(document).success;
}

// The names an author may give a YAML file, which Metabase reads only as `.yaml`.
const YAML_LIKE_NAME = /\.ya?ml$/i;

type NameTest = (entry: string) => boolean;

const isYamlName: NameTest = (entry) => entry.endsWith(YAML_EXTENSION);
const isYamlLikeName: NameTest = (entry) => YAML_LIKE_NAME.test(entry);

async function filesUnder(dir: string, isNamed: NameTest): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries
    .filter(isNamed)
    .filter((entry) => !entry.split(sep).includes(DEPENDENCIES_DIR))
    .filter((entry) => !basename(entry).startsWith(DOTFILE_PREFIX))
    .map((entry) => join(dir, entry));
}

/**
 * The YAML files that `paths` name or, for a directory, hold at any depth but for its dotfiles,
 * sorted, each once.
 */
export async function listYamlFiles(paths: readonly string[]): Promise<string[]> {
  return await listFiles(paths, isYamlName);
}

/**
 * As `listYamlFiles`, with the names that end in `.yml`, or in `.yaml` in another letter case, too.
 */
export async function listYamlLikeFiles(paths: readonly string[]): Promise<string[]> {
  return await listFiles(paths, isYamlLikeName);
}

async function listFiles(paths: readonly string[], isNamed: NameTest): Promise<string[]> {
  const files = new Set<string>();
  for (const path of paths) {
    const found = (await statPath(path)).isDirectory() ? await filesUnder(path, isNamed) : [path];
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

/** The directory a command is run from: the root of the repository whose files it reads. */
export const CURRENT_DIR = ".";

const PATH_SEPARATOR = "/";

function isOutside(fromRoot: string): boolean {
  return fromRoot.startsWith("..") || isAbsolute(fromRoot);
}

// `path` with its symbolic links resolved, but a file's own name kept as named, so a linked file
// is still caught as one; as given when it can't be resolved.
function resolvedPath(path: string): string {
  try {
    if (statSync(path, { throwIfNoEntry: false })?.isDirectory() === true) {
      return realpathSync(path);
    }
    return join(realpathSync(dirname(path)), basename(path));
  } catch {
    return path;
  }
}

// `path`, inside `root` or the root itself, from the root: `/`-separated, and "" for the root. An
// absolute path can reach the root through a symbolic link (on macOS, /tmp is /private/tmp), so
// one that seems outside it is compared again by real paths.
export function pathFromRoot(root: string, path: string): string {
  let fromRoot = relative(root, resolve(root, path));
  if (isOutside(fromRoot) && isAbsolute(path)) {
    fromRoot = relative(realpathSync(root), resolvedPath(path));
  }
  if (isOutside(fromRoot)) {
    throw new ConfigError(`${path} is not a file or folder inside ${resolve(root)}`);
  }
  return fromRoot.split(sep).join(PATH_SEPARATOR);
}

// Metabase's patterns name the entity files, and the CLI never reads one inside `node_modules`, a
// local install that is never committed. Metabase skips a dotfile but reads a file in a dot folder.
const DEPENDENCIES_GLOB = `**/${DEPENDENCIES_DIR}/**`;

const PATTERN_LIST = new Intl.ListFormat("en", { type: "disjunction" });

function entityFileRule(patterns: SerializationEntityFilePatterns): string {
  return `run the command from the root of the repository, where entity files are the files matching ${PATTERN_LIST.format(patterns)}`;
}

// The patterns are Metabase's, so one that would search outside the repository is refused before
// any search: an absolute one, or one with a `..` segment. Glob syntax can spell a `..` segment
// this can't see, so a file the search finds outside the repository is refused too.
function refuseOutsidePatterns(patterns: SerializationEntityFilePatterns): void {
  const outside = patterns.find(
    (pattern) => isAbsolute(pattern) || pattern.split(/[\\/]/).includes(".."),
  );
  if (outside !== undefined) {
    throw new CodedConfigError(
      "response.unexpected-shape",
      `Metabase reported an entity-file pattern outside the repository: ${outside}`,
    );
  }
}

/** Every entity file under `root` by Metabase's `patterns`, from `root`, but for dotfiles. */
export async function repositoryEntityFiles(
  root: string,
  patterns: SerializationEntityFilePatterns,
): Promise<ReadonlySet<string>> {
  refuseOutsidePatterns(patterns);
  const matched = await glob(patterns, {
    cwd: root,
    ignore: [DEPENDENCIES_GLOB],
    expandDirectories: false,
    dot: true,
  });
  const outside = matched.find((path) => isAbsolute(path) || path.split("/").includes(".."));
  if (outside !== undefined) {
    throw new CodedConfigError(
      "response.unexpected-shape",
      `Metabase's entity-file patterns match ${outside}, outside the repository`,
    );
  }
  return new Set(matched.filter((path) => !basename(path).startsWith(".")));
}

async function entityFilesUnder(
  root: string,
  folder: string,
  patterns: SerializationEntityFilePatterns,
  entityFiles: ReadonlySet<string>,
): Promise<string[]> {
  const dir = pathFromRoot(root, folder);
  if (!(await statPath(join(root, dir))).isDirectory()) {
    throw new ConfigError(`${folder} is not a folder`);
  }
  const prefix = dir === "" ? "" : `${dir}${PATH_SEPARATOR}`;
  const found = [...entityFiles].filter((path) => path.startsWith(prefix));
  if (found.length === 0) {
    throw new ConfigError(`${folder} holds no entity file: ${entityFileRule(patterns)}`);
  }
  return found;
}

async function entityFile(
  root: string,
  file: string,
  patterns: SerializationEntityFilePatterns,
  entityFiles: ReadonlySet<string>,
): Promise<string> {
  const path = pathFromRoot(root, file);
  if (!(await statPath(join(root, path))).isFile()) {
    throw new ConfigError(`${file} is not a file`);
  }
  if (!entityFiles.has(path)) {
    throw new ConfigError(`${file} is not an entity file: ${entityFileRule(patterns)}`);
  }
  return path;
}

// tar sends a symbolic link rather than the file it points to, and a rewrite would write through
// it, so a selected file has to be the file itself, under no linked folder.
async function refuseLinked(root: string, paths: readonly string[]): Promise<void> {
  const realRoot = await realpath(root);
  for (const path of paths) {
    if ((await realpath(join(root, path))) !== join(realRoot, path)) {
      throw new ConfigError(`${path} is a symbolic link or lies under one: send the file itself`);
    }
  }
}

export interface EntityFileSelection {
  folders: readonly string[];
  files: readonly string[];
}

/**
 * The entity files, by `patterns`, of `selection` inside `root`: each of its files, and those each
 * of its folders holds at any depth outside `node_modules` folders. They are `/`-separated paths
 * from the root, sorted, each once. Refuses a file that isn't an entity file and a folder that holds
 * none.
 */
export async function selectEntityFiles(
  root: string,
  selection: EntityFileSelection,
  patterns: SerializationEntityFilePatterns,
): Promise<string[]> {
  const entityFiles = await repositoryEntityFiles(root, patterns);
  const selected = new Set<string>();
  for (const folder of selection.folders) {
    for (const file of await entityFilesUnder(root, folder, patterns, entityFiles)) {
      selected.add(file);
    }
  }
  for (const file of selection.files) {
    selected.add(await entityFile(root, file, patterns, entityFiles));
  }
  const paths = [...selected].toSorted();
  await refuseLinked(root, paths);
  return paths;
}

export interface EntityFile {
  path: string;
  content: string;
}

/**
 * The content of each of `paths`, files inside `root`, read one at a time.
 */
export async function readEntityFiles(
  root: string,
  paths: readonly string[],
): Promise<EntityFile[]> {
  const files: EntityFile[] = [];
  for (const path of paths) {
    files.push({ path, content: await readFile(join(root, pathFromRoot(root, path)), "utf8") });
  }
  return files;
}

/**
 * Writes `content` to the file at `path` from `root`, which must lie inside it, unless the file
 * holds it already; says whether it wrote. Refuses a file that no longer holds `sent`, the content
 * the content to write was made from, so a change made meanwhile isn't written over.
 */
export async function rewriteFile(
  root: string,
  path: string,
  content: string,
  sent: string,
): Promise<boolean> {
  const file = join(root, pathFromRoot(root, path));
  const current = await readFile(file, "utf8");
  if (current === content) {
    return false;
  }
  if (current !== sent) {
    throw new ConfigError(`${path} changed while normalize ran, so it was left as it is`);
  }
  // Written in place, the file keeps its owner, its permissions and its hard links. A file that can't
  // be written is refused before it is touched; writeFile empties the file before it writes, so a
  // write that fails partway puts back what was sent.
  await access(file, constants.W_OK);
  try {
    await writeFile(file, content, "utf8");
  } catch (error) {
    try {
      await writeFile(file, sent, "utf8");
    } catch {
      throw new ConfigError(
        `${path} was cut short by a failed write and could not be put back: ${errorMessage(error)}`,
      );
    }
    throw error;
  }
  return true;
}

// macOS tar otherwise adds a `._` file of extended attributes beside each entry.
const TAR_ENV = { ...process.env, COPYFILE_DISABLE: "1" };
// One name a line: BusyBox's tar has no `--null`. GNU tar and bsdtar take a line starting with `-`
// as an option, and GNU tar reads a backslash as the start of an escape.
const TAR_NAME_TERMINATOR = "\n";

function refuseUnlistable(files: readonly string[]): void {
  const unlistable = files.find((file) => /[\r\n\\]/.test(file) || file.startsWith("-"));
  if (unlistable !== undefined) {
    throw new ConfigError(
      `can't archive ${JSON.stringify(unlistable)}: tar reads one name a line, so rename it without a line break, a backslash or a leading -`,
    );
  }
}

/**
 * A `.tgz` of `files`, `/`-separated paths inside `root`, whose entries keep those paths. tar reads
 * the list from its standard input, so no number of files outgrows the argument list.
 */
export async function archiveFiles(
  root: string,
  files: readonly string[],
  signal: AbortSignal,
): Promise<Uint8Array> {
  refuseUnlistable(files);
  const result = await runProcessBinary(TAR, ["-czf", "-", "-T", "-"], {
    cwd: root,
    env: TAR_ENV,
    stdin: files.map((file) => `${file}${TAR_NAME_TERMINATOR}`).join(""),
    signal,
  });
  if (result.exitCode !== 0) {
    throw new CodedConfigError(
      "environment.tool-failed",
      `could not archive the entity files: ${result.stderr.trim()}`,
    );
  }
  return result.stdout;
}

const UNPACKED_DIR_PREFIX = "mb-archive-";

// The archive is Metabase's, so a file is read only where it lies inside the unpacked folder: a
// symbolic link it holds can't bring in a file of this machine.
async function readUnpackedFile(dir: string, path: string): Promise<string> {
  let file: string;
  try {
    file = await realpath(join(dir, path));
  } catch (error) {
    if (isFileNotFoundError(error)) {
      throw new CodedConfigError(
        "response.unexpected-shape",
        `the archive Metabase answered holds no ${path}`,
      );
    }
    throw error;
  }
  if (!file.startsWith(`${dir}${sep}`)) {
    throw new CodedConfigError(
      "response.unexpected-shape",
      `the archive Metabase answered links ${path} outside itself`,
    );
  }
  return readFile(file, "utf8");
}

/**
 * Each of `files` with the content of its path in `archive`, a `.tgz` whose entries sit under one
 * top-level folder, as `archived`. Refuses an archive that lacks one of them.
 */
export async function readArchivedFiles<T extends { path: string }>(
  archive: Uint8Array,
  files: readonly T[],
  signal: AbortSignal,
): Promise<Array<T & { archived: string }>> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), UNPACKED_DIR_PREFIX)));
  try {
    const result = await runProcessBinary(TAR, ["-xzf", "-", "-C", dir, "--strip-components=1"], {
      env: TAR_ENV,
      stdin: archive,
      signal,
    });
    if (result.exitCode !== 0) {
      throw new CodedConfigError(
        "environment.tool-failed",
        `could not unpack the archive Metabase answered: ${result.stderr.trim()}`,
      );
    }
    const read: Array<T & { archived: string }> = [];
    for (const file of files) {
      read.push({ ...file, archived: await readUnpackedFile(dir, file.path) });
    }
    return read;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
