import { z } from "zod";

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
  .object({ entity_id: z.string().min(1), inputs: z.array(z.unknown()).nullish() })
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
  const parsed = TestIdentity.safeParse(document);
  if (!parsed.success) {
    throw new ValidationError(`${path}: a test must have an entity_id`, {
      source: path,
      zodIssues: parsed.error.issues,
    });
  }
  const fixtureIds = (parsed.data.inputs ?? []).flatMap((input) => {
    const fixture = FixtureInput.safeParse(input);
    return fixture.success ? [fixture.data.fixture_id] : [];
  });
  return {
    path,
    entityId: parsed.data.entity_id,
    subject: entityKey({ type: file.type, entityId: file.entityId }),
    fixtureIds,
  };
}

// The entity id of the test fixture a parsed file holds, or null for any other file.
function fixtureEntityId(document: unknown): string | null {
  if (!isPlainObject(document)) {
    return null;
  }
  const meta = SerdesMeta.safeParse(document["serdes/meta"]);
  if (!meta.success || meta.data.at(-1)?.model !== FIXTURE_MODEL) {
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
