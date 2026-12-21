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
 * be read as a file, or did not parse.
 */
export interface ChangedFile {
  path: string;
  base: unknown;
  head: unknown;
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

// What one changed file reads as, before and after the change: the entities a test can cover, by
// `entityKey`, and the fixtures, by entity id.
interface ChangedKeys {
  subjects: Set<string>;
  fixtures: Set<string>;
}

function changedKeys({ path, base, head }: ChangedFile): ChangedKeys {
  const keys: ChangedKeys = { subjects: new Set(), fixtures: new Set() };
  const [before, after] = [classifiedOrOther(path, base), classifiedOrOther(path, head)];
  // A file Metabase would read and no longer takes for a test runs nothing, and no pick would say so.
  if (before.kind === "test" && head !== null && after.kind !== "test") {
    throw new ValidationError(
      `${path} held a test before the change and holds none after it, so Metabase would not run it: restore its serdes/meta model, or delete the file`,
      { source: path, zodIssues: [] },
    );
  }
  for (const file of [before, after]) {
    if (file.kind === "entity") {
      keys.subjects.add(entityKey({ type: file.type, entityId: file.entityId }));
    } else if (file.kind === "fixture") {
      keys.fixtures.add(file.entityId);
    }
  }
  return keys;
}

function readsAny(test: SerializedTest, { subjects, fixtures }: ChangedKeys): boolean {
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

/**
 * The paths of `changes` that hold an entity under test or a fixture that one of `tests` reads,
 * sorted. A test's own file is not among them.
 */
export function readChanges(
  tests: readonly SerializedTest[],
  changes: readonly ChangedFile[],
): string[] {
  return changes
    .filter((change) => tests.some((test) => readsAny(test, changedKeys(change))))
    .map((change) => change.path)
    .toSorted();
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
