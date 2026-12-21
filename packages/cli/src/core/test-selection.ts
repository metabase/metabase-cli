import { z } from "zod";

import { DataTestType } from "@metabase/client/domain/data-test";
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
  const identity = parsedOrRefused(path, TestIdentity, document, "a test must have an entity_id");
  return {
    path,
    entityId: identity.entity_id,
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

const ListedTestDocument = z
  .object({
    entity_id: z.string().min(1),
    name: z.string().min(1),
    inputs: z.array(z.unknown()),
    expectations: z.array(z.unknown()),
    now: z.string().nullish(),
    parameters: z.record(z.string(), z.unknown()).nullish(),
  })
  .loose();
const ListedFixtureDocument = z
  .object({ entity_id: z.string().min(1), name: z.string().min(1), rows: z.array(z.unknown()) })
  .loose();
const ListedTransformDocument = z
  .object({ target: z.object({ name: z.string().min(1), schema: z.string().nullish() }).loose() })
  .loose();

// A test as its file states it: what `mb test get --full` gives of a saved one that the depth floor
// and the can't-fail lint read, beside its file and the entity it tests.
const ListedTest = z.object({
  file: z.string(),
  entity_id: z.string(),
  test_type: DataTestType,
  subject_entity_id: z.string(),
  name: z.string(),
  inputs: z.array(z.unknown()),
  expectations: z.array(z.unknown()),
  now: z.string().nullable(),
  // An action test's values for the action's parameters; null for every other type.
  parameters: z.record(z.string(), z.unknown()).nullable(),
});
type ListedTest = z.infer<typeof ListedTest>;

const ListedTransform = z.object({
  file: z.string(),
  entity_id: z.string(),
  name: z.string(),
  target: z.object({ name: z.string(), schema: z.string().nullable() }),
});
type ListedTransform = z.infer<typeof ListedTransform>;

// A test fixture as its file states it: the rows an input that names it reads.
const ListedFixture = z.object({
  file: z.string(),
  entity_id: z.string(),
  name: z.string(),
  rows: z.array(z.unknown()),
});
type ListedFixture = z.infer<typeof ListedFixture>;

/** The tests, transforms and test fixtures the entity files sent hold, read from the files. */
export const EntityFileListing = z.object({
  tests: z.array(ListedTest),
  transforms: z.array(ListedTransform),
  fixtures: z.array(ListedFixture),
});
export type EntityFileListing = z.infer<typeof EntityFileListing>;

/** One parsed entity file: its path from the root of the repository and its YAML. */
export interface ParsedFile {
  path: string;
  document: unknown;
}

function parsedOrRefused<T>(
  path: string,
  schema: z.ZodType<T>,
  document: unknown,
  rule: string,
): T {
  const parsed = schema.safeParse(document);
  if (!parsed.success) {
    throw new ValidationError(`${path}: ${rule}`, { source: path, zodIssues: parsed.error.issues });
  }
  return parsed.data;
}

function listedTest(path: string, document: unknown): ListedTest | null {
  const file = classifyContentFile(path, document);
  if (file.kind !== "test") {
    return null;
  }
  const rule = "a test must have an entity_id, a name, and lists of inputs and expectations";
  const test = parsedOrRefused(path, ListedTestDocument, document, rule);
  return {
    file: path,
    entity_id: test.entity_id,
    test_type: file.type,
    subject_entity_id: file.entityId,
    name: test.name,
    inputs: test.inputs,
    expectations: test.expectations,
    now: test.now ?? null,
    parameters: test.parameters ?? null,
  };
}

function listedTransform(path: string, document: unknown): ListedTransform | null {
  const file = classifyContentFile(path, document);
  if (file.kind !== "entity" || file.type !== "transform") {
    return null;
  }
  const rule = "a Transform's target must have a name";
  const { target } = parsedOrRefused(path, ListedTransformDocument, document, rule);
  return {
    file: path,
    entity_id: file.entityId,
    name: file.name,
    target: { name: target.name, schema: target.schema ?? null },
  };
}

function listedFixture(path: string, document: unknown): ListedFixture | null {
  if (classifyContentFile(path, document).kind !== "fixture") {
    return null;
  }
  const rule = "a TestFixture must have an entity_id, a name and a list of rows";
  const fixture = parsedOrRefused(path, ListedFixtureDocument, document, rule);
  return { file: path, entity_id: fixture.entity_id, name: fixture.name, rows: fixture.rows };
}

function present<T>(value: T | null): T[] {
  return value === null ? [] : [value];
}

/** The tests, transforms and test fixtures among `files`, in file order. */
export function entityFileListing(files: readonly ParsedFile[]): EntityFileListing {
  return {
    tests: files.flatMap(({ path, document }) => present(listedTest(path, document))),
    transforms: files.flatMap(({ path, document }) => present(listedTransform(path, document))),
    fixtures: files.flatMap(({ path, document }) => present(listedFixture(path, document))),
  };
}
