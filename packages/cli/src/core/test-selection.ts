import { z } from "zod";

import { ConfigError, ValidationError } from "@metabase/client/errors";

import { classifyContentFile, type ContentFile, entityKey } from "./ci-affected";

/** A serialized data test: its file, its own entity id, what it tests and the fixtures it reads. */
export interface SerializedTest {
  path: string;
  entityId: string;
  // The entity under test, as `entityKey` writes it.
  subject: string;
  fixtureIds: string[];
}

/**
 * One file a change touched, read before and after it: null where the file did not exist, could not
 * be read as a file, or did not parse. `gone` says the work tree holds no YAML file at `path`, as
 * after a delete, a move, or a rename away from `.yaml`, apart from a file that is there and doesn't
 * parse.
 */
export interface ChangedFile {
  path: string;
  base: unknown;
  head: unknown;
  gone: boolean;
}

const TestIdentity = z.object({ entity_id: z.string().min(1) }).loose();
const TEST_FILE_REF = /\/|\.ya?ml$/;

/** Whether a `--test` value names a test by its file rather than by its entity id. */
export function isTestFileRef(ref: string): boolean {
  return TEST_FILE_REF.test(ref);
}

/** The test a parsed file holds, or null for any other file. */
export function serializedTest(path: string, document: unknown): SerializedTest | null {
  const file = classifyContentFile(path, document);
  if (file.kind !== "test") {
    return null;
  }
  const parsed = TestIdentity.safeParse(document);
  if (!parsed.success) {
    throw new ValidationError(`${path}: a test must have an entity_id`, {
      source: path,
      zodIssues: parsed.error.issues,
    });
  }
  return {
    path,
    entityId: parsed.data.entity_id,
    subject: entityKey({ type: file.type, entityId: file.entityId }),
    fixtureIds: file.fixtureIds,
  };
}

// A changed file that doesn't classify names no entity and no fixture: the files sent are classified
// strictly elsewhere.
function classifiedOrOther(path: string, document: unknown): ContentFile {
  try {
    return classifyContentFile(path, document);
  } catch (error) {
    if (error instanceof ValidationError) {
      return { kind: "other" };
    }
    throw error;
  }
}

/** Entities a test can cover, by `entityKey`, and fixtures, by entity id. */
export interface EntityKeys {
  subjects: Set<string>;
  fixtures: Set<string>;
}

// What one changed file holds, before and after the change.
function changedKeys({ path, base, head }: ChangedFile): EntityKeys {
  const keys: EntityKeys = { subjects: new Set(), fixtures: new Set() };
  const [before, after] = [classifiedOrOther(path, base), classifiedOrOther(path, head)];
  // A file Metabase would read and no longer takes for a test runs nothing, and no pick would say so.
  if (before.kind === "test" && head !== null && after.kind !== "test") {
    throw new ValidationError(
      `${path} held a test before the change and holds none after it, so Metabase would not run it: restore its serdes/meta model, or delete the file`,
      { source: path, zodIssues: [] },
    );
  }
  addKeys(keys, before);
  addKeys(keys, after);
  return keys;
}

function addKeys(keys: EntityKeys, file: ContentFile): void {
  if (file.kind === "entity") {
    keys.subjects.add(entityKey({ type: file.type, entityId: file.entityId }));
  } else if (file.kind === "fixture") {
    keys.fixtures.add(file.entityId);
  }
}

function readsAny(test: SerializedTest, { subjects, fixtures }: EntityKeys): boolean {
  return subjects.has(test.subject) || test.fixtureIds.some((id) => fixtures.has(id));
}

/**
 * The entity ids of `tests` a change affects, sorted: a test whose own file changed, a test whose
 * entity under test changed, and a test that reads a fixture that changed. An entity or fixture
 * counts as changed by its entity id before and after the change, so a deleted or renamed one counts.
 * Refuses a changed file that held a test before the change and holds none after it.
 */
export function affectedTests(
  tests: readonly SerializedTest[],
  changes: readonly ChangedFile[],
): string[] {
  const changedPaths = new Set(changes.filter((c) => c.head !== null).map((c) => c.path));
  const keys = changes.map(changedKeys);
  const affected = tests.filter(
    (test) => changedPaths.has(test.path) || keys.some((changed) => readsAny(test, changed)),
  );
  return [...new Set(affected.map((test) => test.entityId))].toSorted();
}

/** A changed file, and the entities under test and fixtures in it that a test reads. */
export interface ReadChange {
  path: string;
  subjects: string[];
  fixtures: string[];
}

/**
 * Each of `changes` that holds an entity under test or a fixture that one of `tests` reads, sorted by
 * path. A test's own file is not among them.
 */
export function readChanges(
  tests: readonly SerializedTest[],
  changes: readonly ChangedFile[],
): ReadChange[] {
  return changes
    .map((change) => {
      const { subjects, fixtures } = changedKeys(change);
      return {
        path: change.path,
        subjects: [...subjects].filter((key) => tests.some((test) => test.subject === key)),
        fixtures: [...fixtures].filter((id) => tests.some((test) => test.fixtureIds.includes(id))),
      };
    })
    .filter((change) => change.subjects.length > 0 || change.fixtures.length > 0)
    .toSorted((a, b) => a.path.localeCompare(b.path));
}

/** A parsed file and its path. */
export interface ParsedFile {
  path: string;
  document: unknown;
}

/** The entities under test and the fixtures that `files` hold. */
export function heldKeys(files: readonly ParsedFile[]): EntityKeys {
  const held: EntityKeys = { subjects: new Set(), fixtures: new Set() };
  for (const { path, document } of files) {
    addKeys(held, classifiedOrOther(path, document));
  }
  return held;
}

/**
 * The entity ids of the tests `refs` name, each by its entity id or by its file from the root of the
 * repository, in the order named, each once. Refuses a name that no test among `tests` has.
 */
export function pickedTests(refs: readonly string[], tests: readonly SerializedTest[]): string[] {
  const picked = refs.map((ref) => {
    const byPath = isTestFileRef(ref);
    const test = tests.find((t) => (byPath ? t.path === ref : t.entityId === ref));
    if (test === undefined) {
      const what = byPath ? "no test file" : "no test's entity id";
      throw new ConfigError(`--test ${ref} names ${what} among the entity files sent`);
    }
    return test.entityId;
  });
  return [...new Set(picked)];
}
