import type { Stats } from "node:fs";
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import { glob } from "tinyglobby";

import type { SerializationEntityFilePatterns } from "@metabase/client/domain/serialization";
import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";

import { runProcessBinary } from "./process";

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

/** The directory a command is run from: the root of the repository whose files it reads. */
export const CURRENT_DIR = ".";

const PATH_SEPARATOR = "/";

// `path`, inside `root` or the root itself, from the root: `/`-separated, and "" for the root.
function pathFromRoot(root: string, path: string): string {
  const fromRoot = relative(root, resolve(root, path));
  if (fromRoot.startsWith("..") || isAbsolute(fromRoot)) {
    throw new ConfigError(`${path} is not a file or folder inside ${resolve(root)}`);
  }
  return fromRoot.split(sep).join(PATH_SEPARATOR);
}

// Metabase's patterns name the entity files, and the CLI never reads one inside `node_modules`. A
// glob matches neither a dotfile nor a file in a dot folder.
const DEPENDENCIES_GLOB = `**/${DEPENDENCIES_DIR}/**`;

const PATTERN_LIST = new Intl.ListFormat("en", { type: "disjunction" });

function entityFileRule(patterns: SerializationEntityFilePatterns): string {
  return `run the command from the root of the repository, where entity files are the files matching ${PATTERN_LIST.format(patterns)}`;
}

// The patterns are Metabase's, so one that would search outside the repository is refused before
// any search: an absolute one, or one with a `..` segment.
function refuseOutsidePatterns(patterns: SerializationEntityFilePatterns): void {
  const outside = patterns.find(
    (pattern) => isAbsolute(pattern) || pattern.split(/[\\/]/).includes(".."),
  );
  if (outside !== undefined) {
    throw new ConfigError(
      `Metabase reported an entity-file pattern outside the repository: ${outside}`,
    );
  }
}

async function repositoryEntityFiles(
  root: string,
  patterns: SerializationEntityFilePatterns,
): Promise<ReadonlySet<string>> {
  refuseOutsidePatterns(patterns);
  return new Set(
    await glob(patterns, { cwd: root, ignore: [DEPENDENCIES_GLOB], expandDirectories: false }),
  );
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
  directories: readonly string[];
  files: readonly string[];
}

/**
 * The entity files, by `patterns`, of `selection` inside `root`: each of its files, and those each
 * of its directories holds at any depth outside `node_modules` folders. They are `/`-separated
 * paths from the root, sorted, each once. Refuses a file that isn't an entity file and a directory
 * that holds none.
 */
export async function selectEntityFiles(
  root: string,
  selection: EntityFileSelection,
  patterns: SerializationEntityFilePatterns,
): Promise<string[]> {
  const entityFiles = await repositoryEntityFiles(root, patterns);
  const selected = new Set<string>();
  for (const folder of selection.directories) {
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
const TAR_NAME_TERMINATOR = "\0";

/**
 * A `.tgz` of `files`, `/`-separated paths inside `root`, whose entries keep those paths. tar reads
 * the list from its standard input, so no number of files outgrows the argument list.
 */
export async function archiveFiles(
  root: string,
  files: readonly string[],
  signal: AbortSignal,
): Promise<Uint8Array> {
  const result = await runProcessBinary(TAR, ["-czf", "-", "--null", "-T", "-"], {
    cwd: root,
    env: TAR_ENV,
    stdin: files.map((file) => `${file}${TAR_NAME_TERMINATOR}`).join(""),
    signal,
  });
  if (result.exitCode !== 0) {
    throw new ConfigError(`could not archive the entity files: ${result.stderr.trim()}`);
  }
  return result.stdout;
}

const UNPACKED_DIR_PREFIX = "mb-archive-";

export interface ArchivedFile {
  path: string;
  content: string;
}

// The archive is Metabase's, so a file is read only where it lies inside the unpacked folder: a
// symbolic link it holds can't bring in a file of this machine.
async function readUnpackedFile(dir: string, path: string): Promise<string> {
  let file: string;
  try {
    file = await realpath(join(dir, path));
  } catch (error) {
    if (isFileNotFoundError(error)) {
      throw new ConfigError(`the archive Metabase answered holds no ${path}`);
    }
    throw error;
  }
  if (!file.startsWith(`${dir}${sep}`)) {
    throw new ConfigError(`the archive Metabase answered links ${path} outside itself`);
  }
  return readFile(file, "utf8");
}

/**
 * The content of each of `paths` in `archive`, a `.tgz` whose entries sit under one top-level
 * folder, in the order of `paths`. Refuses an archive that lacks one of them.
 */
export async function readArchivedFiles(
  archive: Uint8Array,
  paths: readonly string[],
  signal: AbortSignal,
): Promise<ArchivedFile[]> {
  const dir = await realpath(await mkdtemp(join(tmpdir(), UNPACKED_DIR_PREFIX)));
  try {
    const result = await runProcessBinary(TAR, ["-xzf", "-", "-C", dir, "--strip-components=1"], {
      env: TAR_ENV,
      stdin: archive,
      signal,
    });
    if (result.exitCode !== 0) {
      throw new ConfigError(
        `could not unpack the archive Metabase answered: ${result.stderr.trim()}`,
      );
    }
    const files: ArchivedFile[] = [];
    for (const path of paths) {
      files.push({ path, content: await readUnpackedFile(dir, path) });
    }
    return files;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
