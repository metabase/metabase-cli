import { z } from "zod";

import { DataTestType } from "@metabase/client/domain/data-test";
import { ConfigError, ValidationError } from "@metabase/client/errors";
import { isPlainObject } from "@metabase/client/predicates";

import { classifyContentFile, entityKey } from "./ci-affected";

/** A serialized data test: its file, its own entity id, what it tests and the fixtures it reads. */
export interface SerializedTest {
  path: string;
  entityId: string;
  // The entity under test, as `entityKey` writes it.
  subject: string;
  fixtureIds: string[];
}

/** One file a change touched, read before and after it: null where the file did not exist. */
export interface ChangedFile {
  path: string;
  base: unknown;
  head: unknown;
}

const TestIdentity = z
  .object({ entity_id: z.string().min(1), inputs: z.array(z.unknown()) })
  .loose();
const FixtureInput = z
  .object({ format: z.literal("fixture"), fixture_id: z.string().min(1) })
  .loose();
const FixtureIdentity = z.object({ entity_id: z.string().min(1) }).loose();
const SerdesMeta = z.array(z.object({ model: z.string() }).loose()).min(1);
const FIXTURE_MODEL = "TestFixture";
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
  const rule = "a test must have an entity_id and a list of inputs";
  const identity = parsedOrRefused(path, TestIdentity, document, rule);
  const fixtureIds = identity.inputs.flatMap((input) => {
    const fixture = FixtureInput.safeParse(input);
    return fixture.success ? [fixture.data.fixture_id] : [];
  });
  return {
    path,
    entityId: identity.entity_id,
    subject: entityKey({ type: file.type, entityId: file.entityId }),
    fixtureIds,
  };
}

function isFixtureDocument(document: unknown): boolean {
  if (!isPlainObject(document)) {
    return false;
  }
  const meta = SerdesMeta.safeParse(document["serdes/meta"]);
  return meta.success && meta.data.at(-1)?.model === FIXTURE_MODEL;
}

// The entity id of the test fixture a parsed file holds, or null for any other file.
function fixtureEntityId(document: unknown): string | null {
  if (!isFixtureDocument(document)) {
    return null;
  }
  const fixture = FixtureIdentity.safeParse(document);
  return fixture.success ? fixture.data.entity_id : null;
}

// The entity a test can cover that a parsed file holds, as `entityKey` writes it, or null. A changed
// file that doesn't classify names no entity: the files sent are classified strictly elsewhere.
function subjectKey(path: string, document: unknown): string | null {
  try {
    const file = classifyContentFile(path, document);
    return file.kind === "entity" ? entityKey({ type: file.type, entityId: file.entityId }) : null;
  } catch (error) {
    if (error instanceof ValidationError) {
      return null;
    }
    throw error;
  }
}

/**
 * The entity ids of `tests` a change affects, sorted: a test whose own file changed, a test whose
 * entity under test changed, and a test that reads a fixture that changed. An entity or fixture
 * counts as changed by its entity id before and after the change, so a deleted or renamed one counts.
 */
export function affectedTests(
  tests: readonly SerializedTest[],
  changes: readonly ChangedFile[],
): string[] {
  const changedPaths = new Set(changes.filter((c) => c.head !== null).map((c) => c.path));
  const subjects = new Set<string>();
  const fixtures = new Set<string>();
  for (const { path, base, head } of changes) {
    for (const document of [base, head]) {
      const subject = subjectKey(path, document);
      const fixture = fixtureEntityId(document);
      if (subject !== null) {
        subjects.add(subject);
      }
      if (fixture !== null) {
        fixtures.add(fixture);
      }
    }
  }
  const affected = tests.filter(
    (test) =>
      changedPaths.has(test.path) ||
      subjects.has(test.subject) ||
      test.fixtureIds.some((id) => fixtures.has(id)),
  );
  return [...new Set(affected.map((test) => test.entityId))].toSorted();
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

// The entities besides transforms whose tests Metabase runs from files. An action test runs only
// once saved.
const ListedEntityType = z.enum(["card", "segment", "measure"]);
const CardKind = z.enum(["question", "model", "metric"]);
const CardKindDocument = z.object({ type: CardKind }).loose();

// A card, segment or measure as its file states it, with the kind coverage gives it: a card's
// `type`, else the entity's type.
const ListedEntity = z.object({
  file: z.string(),
  type: ListedEntityType,
  kind: z.enum([...CardKind.options, "segment", "measure"]),
  entity_id: z.string(),
  name: z.string(),
});
type ListedEntity = z.infer<typeof ListedEntity>;

// A test fixture as its file states it: the rows an input that names it reads.
const ListedFixture = z.object({
  file: z.string(),
  entity_id: z.string(),
  name: z.string(),
  rows: z.array(z.unknown()),
});
type ListedFixture = z.infer<typeof ListedFixture>;

/**
 * The tests, transforms, cards, segments, measures and test fixtures the entity files sent hold,
 * read from the files.
 */
export const EntityFileListing = z.object({
  tests: z.array(ListedTest),
  transforms: z.array(ListedTransform),
  entities: z.array(ListedEntity),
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

function listedEntity(path: string, document: unknown): ListedEntity | null {
  const file = classifyContentFile(path, document);
  if (file.kind !== "entity") {
    return null;
  }
  const type = ListedEntityType.safeParse(file.type);
  if (!type.success) {
    return null;
  }
  const kind =
    type.data === "card"
      ? parsedOrRefused(path, CardKindDocument, document, "a Card must have a type").type
      : type.data;
  return { file: path, type: type.data, kind, entity_id: file.entityId, name: file.name };
}

function listedFixture(path: string, document: unknown): ListedFixture | null {
  if (!isFixtureDocument(document)) {
    return null;
  }
  const rule = "a TestFixture must have an entity_id, a name and a list of rows";
  const fixture = parsedOrRefused(path, ListedFixtureDocument, document, rule);
  return { file: path, entity_id: fixture.entity_id, name: fixture.name, rows: fixture.rows };
}

function present<T>(value: T | null): T[] {
  return value === null ? [] : [value];
}

/** The tests, transforms, cards, segments, measures and test fixtures among `files`, in file order. */
export function entityFileListing(files: readonly ParsedFile[]): EntityFileListing {
  return {
    tests: files.flatMap(({ path, document }) => present(listedTest(path, document))),
    transforms: files.flatMap(({ path, document }) => present(listedTransform(path, document))),
    entities: files.flatMap(({ path, document }) => present(listedEntity(path, document))),
    fixtures: files.flatMap(({ path, document }) => present(listedFixture(path, document))),
  };
}
