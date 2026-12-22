import { readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";

import type { SerializationEntityFilePatterns } from "@metabase/client/domain/serialization";
import { ConfigError, hasErrorCode, ValidationError } from "@metabase/client/errors";

import {
  type DiffEntry,
  parseNameStatus,
  parseStatusPorcelain,
  TESTED_MODEL_PATTERN,
} from "../../core/ci-affected";
import {
  type ChangedFile,
  type EntityKeys,
  isTestFileRef,
  heldKeys,
  type ReadChange,
  readChanges,
  type SerializedTest,
  serializedTest,
} from "../../core/test-selection";
import {
  CURRENT_DIR,
  type EntityFile,
  listYamlLikeFiles,
  pathFromRoot,
  repositoryEntityFiles,
} from "../../runtime/entity-files";
import {
  diffNameStatusToWorkTree,
  fileModesAt,
  readFilesAt,
  repositoryRoot,
  resolveCommit,
  statusPorcelain,
} from "../../runtime/git";
import { parseMetabaseYaml } from "../../runtime/yaml";

/** Each `--test` value, its file named from the root of the repository as the files sent are. */
export function testRefsFromRoot(refs: readonly string[]): string[] {
  return refs.map((ref) => (isTestFileRef(ref) ? pathFromRoot(CURRENT_DIR, ref) : ref));
}

/**
 * The tests among `files`, the entity files sent. Throws, naming the file, on one that doesn't read,
 * and on two tests of one entity id.
 */
export function checkedTests(files: readonly EntityFile[]): SerializedTest[] {
  const tests = files.flatMap(({ path, content }) => {
    const test = serializedTest(path, parseMetabaseYaml(content, path));
    return test === null ? [] : [test];
  });
  const fileOf = new Map<string, string>();
  for (const test of tests) {
    const other = fileOf.get(test.entityId);
    if (other !== undefined) {
      throw new ValidationError(
        `${other} and ${test.path} hold tests with one entity id, ${test.entityId}: give each test its own entity id`,
        { source: test.path, zodIssues: [] },
      );
    }
    fileOf.set(test.entityId, test.path);
  }
  return tests;
}

// A path that isn't a readable regular file, such as a folder named like a YAML file, a named pipe, a
// dangling link, a loop of links, or a path under a folder that a file or a link to one replaced,
// holds nothing Metabase reads. Each file sent was read before this, so a failed read there stops
// the run.
const UNREADABLE_CODES = ["ENOENT", "ENOTDIR", "EACCES", "ELOOP"];

async function readableFile(path: string): Promise<string | null> {
  try {
    return (await stat(path)).isFile() ? await readFile(path, "utf8") : null;
  } catch (error) {
    if (UNREADABLE_CODES.some((code) => hasErrorCode(error, code))) {
      return null;
    }
    throw error;
  }
}

const TEST_MODEL_NAME = new RegExp(`\\b(${TESTED_MODEL_PATTERN})Test\\b`);

// Whether a YAML file that isn't an entity file holds a serialized test, which Metabase would skip.
// A file that doesn't read counts when its text names a test model anywhere, as its test would not
// run either.
function isSkippedTest(path: string, content: string): boolean {
  try {
    return serializedTest(path, parseMetabaseYaml(content, path)) !== null;
  } catch (error) {
    if (error instanceof ValidationError) {
      return TEST_MODEL_NAME.test(content);
    }
    throw error;
  }
}

// A folder whose name starts with a dot, such as `.scratch`, holds a working copy's own files, so a
// test there that isn't an entity file is taken for a backup. A test in a dot folder that Metabase's
// patterns match, such as one under `collections/`, is an entity file, and is sent.
function inDotFolder(fromRoot: string): boolean {
  return fromRoot
    .split("/")
    .slice(0, -1)
    .some((folder) => folder.startsWith("."));
}

/**
 * Refuses `folders` when one holds a test in a YAML file that isn't an entity file, such as one
 * beside a data app's source: Metabase reads no such file, so the test would silently not run. A
 * test in a dot folder is left alone.
 */
export async function refuseSkippedTests(
  folders: readonly string[],
  files: readonly EntityFile[],
): Promise<void> {
  const sent = new Set(files.map((file) => file.path));
  const skipped: string[] = [];
  for (const path of await listYamlLikeFiles(folders)) {
    // A folder can be named absolute or through `..`, and the files sent are named from the root.
    const fromRoot = pathFromRoot(CURRENT_DIR, path);
    const skip = sent.has(fromRoot) || inDotFolder(fromRoot);
    const content = skip ? null : await readableFile(path);
    if (content !== null && isSkippedTest(fromRoot, content)) {
      skipped.push(fromRoot);
    }
  }
  if (skipped.length > 0) {
    throw new ConfigError(
      `Metabase reads no test from ${skipped.join(", ")}, as none is an entity file: move each test to the folder beside its entity's file that has the file's name, such as \`orders/\` for \`orders.yaml\`, in a file whose name ends in \`.yaml\`, where an export writes it`,
    );
  }
}

function holdsAll(keys: EntityKeys, { subjects, fixtures }: ReadChange): boolean {
  return (
    subjects.every((key) => keys.subjects.has(key)) && fixtures.every((id) => keys.fixtures.has(id))
  );
}

function holdsAny(keys: EntityKeys, { subjects, fixtures }: ReadChange): boolean {
  return (
    subjects.some((key) => keys.subjects.has(key)) || fixtures.some((id) => keys.fixtures.has(id))
  );
}

// Whether a changed file outside the files sent still stands for what a picked test reads: it is
// there, and doesn't read as an entity or fixture with another entity id. One that is there but
// doesn't parse or classify, such as one whose edit broke it, still does.
function isUnsentCopy(change: ReadChange, file: ChangedFile): boolean {
  if (file.gone) {
    return false;
  }
  const keys = heldKeys([{ path: change.path, document: file.head }]);
  const readsAsAnother = keys.subjects.size + keys.fixtures.size > 0 && !holdsAny(keys, change);
  return !readsAsAnother;
}

// The copies but those in a dot folder that aren't entity files by Metabase's `patterns`: such a
// file is a working copy's own, a backup, as a test there is.
async function notBackups(
  copies: readonly ReadChange[],
  patterns: SerializationEntityFilePatterns,
): Promise<ReadChange[]> {
  const entityFiles = await repositoryEntityFiles(CURRENT_DIR, patterns);
  return copies.filter((change) => !inDotFolder(change.path) || entityFiles.has(change.path));
}

/**
 * Refuses a change that `picked`, the tests a change picked, read from a file the files sent don't
 * hold: Metabase would run the test against the instance's version, or, when a file sent holds the
 * entity or fixture under its entity id, against that file. A changed file is excused when a file
 * sent holds what it held and the file is gone, as after a move, reads as an entity or fixture with
 * another entity id, or is in a dot folder and isn't an entity file by Metabase's `patterns`.
 */
export async function refuseUnsentChanges(
  picked: readonly SerializedTest[],
  changes: readonly ChangedFile[],
  files: readonly EntityFile[],
  patterns: SerializationEntityFilePatterns,
): Promise<void> {
  const sent = new Set(files.map((file) => file.path));
  const outside = readChanges(picked, changes).filter((change) => !sent.has(change.path));
  if (outside.length === 0) {
    return;
  }
  // git can report a move as a deleted file and a new one, which a file sent then holds.
  const held = heldKeys(
    files.map(({ path, content }) => ({ path, document: parseMetabaseYaml(content, path) })),
  );
  const unsent = outside.filter((change) => !holdsAll(held, change));
  if (unsent.length > 0) {
    const paths = unsent.map((change) => change.path).join(", ");
    throw new ConfigError(
      `The tests that ${paths} picked would read the instance's version of it, as no file sent holds its entity id: send it with --folder or --file, or, for a file deleted or renamed away from .yaml, change the tests that read it`,
    );
  }
  const byPath = new Map(changes.map((file) => [file.path, file]));
  const candidates = outside.filter((change) => {
    const file = byPath.get(change.path);
    return file !== undefined && isUnsentCopy(change, file);
  });
  const copies = candidates.some((change) => inDotFolder(change.path))
    ? await notBackups(candidates, patterns)
    : candidates;
  if (copies.length > 0) {
    const paths = copies.map((change) => change.path).join(", ");
    throw new ConfigError(
      `The tests that ${paths} picked would read the file sent with its entity id, not ${paths}: make the change in that file, or delete the copy`,
    );
  }
}

interface ChangedPath {
  base: string | null;
  head: string | null;
}

function changedPath(entry: DiffEntry): ChangedPath {
  if (entry.status === "added") {
    return { base: null, head: entry.path };
  }
  if (entry.status === "deleted") {
    // A file git no longer tracks can still be in the work tree, untracked: read it there.
    return { base: entry.path, head: entry.path };
  }
  return { base: entry.status === "renamed" ? entry.oldPath : entry.path, head: entry.path };
}

const YAML_FILE = /\.yaml$/;

// A changed file that doesn't read as YAML names no entity. An entity file among the
// files sent is read strictly before this, so a broken one is refused there.
function parsedOrNull(text: string | null | undefined, source: string): unknown {
  if (text === null || text === undefined) {
    return null;
  }
  try {
    return parseMetabaseYaml(text, source);
  } catch (error) {
    if (error instanceof ValidationError) {
      return null;
    }
    throw error;
  }
}

/**
 * Each `.yaml` file that differs between `ref` and the work tree, untracked files included, read at
 * `ref` and in the work tree. Paths are from the root of the repository, which must be the current
 * directory, as it is for the files sent.
 */
export async function changedFiles(
  ref: string,
  flag: string,
  signal: AbortSignal,
): Promise<ChangedFile[]> {
  const root = await repositoryRoot(CURRENT_DIR, signal);
  if ((await realpath(CURRENT_DIR)) !== (await realpath(root))) {
    throw new ConfigError(`${flag} needs mb to run from the root of the repository, ${root}`);
  }
  const commit = await resolveCommit(root, ref, flag, signal);
  const changes = new Map<string, ChangedPath>();
  for (const entry of parseNameStatus(await diffNameStatusToWorkTree(root, commit, signal))) {
    const change = changedPath(entry);
    changes.set(change.head ?? change.base ?? entry.path, change);
  }
  for (const path of parseStatusPorcelain(await statusPorcelain(root, signal))) {
    if (!changes.has(path)) {
      changes.set(path, { base: path, head: path });
    }
  }
  // A rename keeps its old path's entity in `base`, even under a name Metabase doesn't read.
  const content = [...changes].filter(
    ([path, { base }]) => YAML_FILE.test(path) || (base !== null && YAML_FILE.test(base)),
  );
  const atCommit = await fileModesAt(root, commit, signal);
  // git can't batch a path with a newline, and no export writes one: such a file names no entity.
  const basePaths = content.flatMap(([, { base }]) =>
    base !== null && atCommit.has(base) && !base.includes("\n") ? [base] : [],
  );
  const baseTexts = await readFilesAt(root, commit, basePaths, signal);
  const changed: ChangedFile[] = [];
  for (const [path, { base, head }] of content) {
    const headText =
      head === null || !YAML_FILE.test(head) ? null : await readableFile(join(root, head));
    changed.push({
      path,
      base: base === null ? null : parsedOrNull(baseTexts.get(base), `${commit}:${base}`),
      head: parsedOrNull(headText, path),
      gone: headText === null,
    });
  }
  return changed;
}
