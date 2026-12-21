import { z } from "zod";

import { DATA_TEST_TYPES, type DataTestType } from "@metabase/client/domain/data-test";
import { InternalError, ValidationError } from "@metabase/client/errors";
import { isPlainObject } from "@metabase/client/predicates";

import type { CiWarning } from "./ci-events";

interface PathEntry {
  status: "added" | "modified" | "deleted";
  path: string;
}

interface RenamedEntry {
  status: "renamed";
  path: string;
  oldPath: string;
}

export type DiffEntry = PathEntry | RenamedEntry;

// An entity a test can check.
interface EntityFile {
  kind: "entity";
  type: DataTestType;
  entityId: string;
  name: string;
}

// A serialized test of the entity of its type that it names by entity id.
interface TestFile {
  kind: "test";
  type: DataTestType;
  entityId: string;
  // A test with no expectations checks nothing, so it does not count as testing its entity.
  hasExpectations: boolean;
  // The entity ids of the saved fixtures its inputs read.
  fixtureIds: string[];
}

interface FixtureFile {
  kind: "fixture";
  entityId: string;
}

interface OtherFile {
  kind: "other";
}

export type ContentFile = EntityFile | TestFile | FixtureFile | OtherFile;

export interface ClassifiedChange {
  path: string;
  base: ContentFile | null;
  head: ContentFile | null;
}

const SINGLE_PATH_STATUSES = new Map<string, PathEntry["status"]>([
  ["A", "added"],
  ["M", "modified"],
  ["D", "deleted"],
  ["T", "modified"],
]);

// A score follows R and C always, and M only under -B.
const STATUS_CODE = /^(?:[AMDT](?:\d{3})?|[RC]\d{3})$/;
const RENAME_STATUS = "R";
// A copy leaves its source untouched, so only the new path is a change.
const COPY_STATUS = "C";

function nameStatusError(message: string): InternalError {
  return new InternalError(`git diff --name-status -z: ${message}`);
}

function requireToken(token: string | undefined, what: string): string {
  if (token === undefined || token === "") {
    throw nameStatusError(`missing ${what}`);
  }
  return token;
}

export function parseNameStatus(output: string): DiffEntry[] {
  if (output === "") {
    return [];
  }
  if (!output.endsWith("\0")) {
    throw nameStatusError("truncated: the output does not end in a NUL");
  }
  const tokens = output.slice(0, -1).split("\0");
  const entries: DiffEntry[] = [];
  let index = 0;
  while (index < tokens.length) {
    const code = requireToken(tokens[index], "a status");
    if (!STATUS_CODE.test(code)) {
      throw nameStatusError(`unexpected status "${code}"`);
    }
    const missingPath = `a path for status "${code}"`;
    const first = tokens[index + 1];
    const second = tokens[index + 2];
    const letter = code.charAt(0);
    const single = SINGLE_PATH_STATUSES.get(letter);
    if (single !== undefined) {
      entries.push({ status: single, path: requireToken(first, missingPath) });
      index += 2;
      continue;
    }
    if (letter === RENAME_STATUS) {
      entries.push({
        status: "renamed",
        path: requireToken(second, missingPath),
        oldPath: requireToken(first, missingPath),
      });
      index += 3;
      continue;
    }
    if (letter === COPY_STATUS) {
      requireToken(first, missingPath);
      entries.push({ status: "added", path: requireToken(second, missingPath) });
      index += 3;
      continue;
    }
    throw nameStatusError(`unexpected status "${code}"`);
  }
  return entries;
}

const PORCELAIN_STATUS_WIDTH = 2;
const PORCELAIN_SOURCE_STATUSES = new Set(["R", "C"]);

// `git status --porcelain -z` writes `XY path` per entry; a rename or copy is followed by its
// source path as a separate token, which is not itself a change.
export function parseStatusPorcelain(output: string): string[] {
  if (output === "") {
    return [];
  }
  if (!output.endsWith("\0")) {
    throw new InternalError(
      "git status --porcelain -z: truncated: the output does not end in a NUL",
    );
  }
  const paths: string[] = [];
  let sourceFollows = false;
  for (const record of output.slice(0, -1).split("\0")) {
    if (sourceFollows) {
      sourceFollows = false;
      continue;
    }
    const status = record.slice(0, PORCELAIN_STATUS_WIDTH);
    const path = record.slice(PORCELAIN_STATUS_WIDTH + 1);
    if (
      status.length !== PORCELAIN_STATUS_WIDTH ||
      record.charAt(PORCELAIN_STATUS_WIDTH) !== " " ||
      path === ""
    ) {
      throw new InternalError(`git status --porcelain -z: malformed entry "${record}"`);
    }
    paths.push(path);
    sourceFollows = [...status].some((letter) => PORCELAIN_SOURCE_STATUSES.has(letter));
  }
  return paths;
}

const SERDES_META_KEY = "serdes/meta";

const TransformDocument = z
  .object({
    entity_id: z.string().min(1),
    name: z.string().min(1),
    source: z.unknown(),
    target: z.unknown(),
  })
  .loose();

const TRANSFORM_RULE = "a Transform must have an entity_id, a name, a source and a target";

const EntityDocument = z.object({ entity_id: z.string().min(1), name: z.string().min(1) }).loose();

const SERDES_MODELS: Record<DataTestType, string> = {
  transform: "Transform",
  card: "Card",
  segment: "Segment",
  measure: "Measure",
  action: "Action",
};

const TEST_MODELS: ReadonlyMap<string, DataTestType> = new Map(
  DATA_TEST_TYPES.map((type) => [`${SERDES_MODELS[type]}Test`, type]),
);

type EntityTestType = Exclude<DataTestType, "transform">;

function isEntityTestType(type: DataTestType): type is EntityTestType {
  return type !== "transform";
}

const ENTITY_MODELS: ReadonlyMap<string, EntityTestType> = new Map(
  DATA_TEST_TYPES.filter(isEntityTestType).map((type) => [SERDES_MODELS[type], type]),
);
const TestDocument = z
  .object({ inputs: z.array(z.unknown()).nullish(), expectations: z.array(z.unknown()).nullish() })
  .loose();
const FixtureInput = z.object({ fixture_id: z.string().min(1) }).loose();
const FixtureDocument = z.object({ entity_id: z.string().min(1) }).loose();
const FIXTURE_MODEL = "TestFixture";
const FIXTURE_INPUT_FORMAT = "fixture";
const EntityReference = z.string().min(1);

const SerdesMeta = z.array(z.object({ model: z.string() }).loose()).min(1);

function parseOrRefuse<T>(path: string, schema: z.ZodType<T>, value: unknown, rule: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(`${path}: ${rule}`, { source: path, zodIssues: parsed.error.issues });
  }
  return parsed.data;
}

// A malformed input is the server's to refuse when the test runs: here it only names no fixture, so
// the test still counts for its entity and its other inputs still reach theirs.
function fixtureIdsOf(inputs: readonly unknown[]): string[] {
  return inputs.flatMap((input) => {
    if (!isPlainObject(input) || input["format"] !== FIXTURE_INPUT_FORMAT) {
      return [];
    }
    const parsed = FixtureInput.safeParse(input);
    return parsed.success ? [parsed.data.fixture_id] : [];
  });
}

export function classifyContentFile(path: string, document: unknown): ContentFile {
  if (!isPlainObject(document) || !(SERDES_META_KEY in document)) {
    return { kind: "other" };
  }
  const meta = parseOrRefuse(
    path,
    SerdesMeta,
    document[SERDES_META_KEY],
    `${SERDES_META_KEY} must be a non-empty list of entries with a model`,
  );
  // serdes/meta is the path from the root entity down to this file's own entity, which comes last.
  const last = meta.at(-1);
  if (last === undefined) {
    throw new InternalError(
      `${path}: ${SERDES_META_KEY} passed a non-empty check but has no entries`,
    );
  }
  if (last.model === "Transform") {
    const transform = parseOrRefuse(path, TransformDocument, document, TRANSFORM_RULE);
    return {
      kind: "entity",
      type: "transform",
      entityId: transform.entity_id,
      name: transform.name,
    };
  }
  if (last.model === FIXTURE_MODEL) {
    const fixture = parseOrRefuse(
      path,
      FixtureDocument,
      document,
      `a ${FIXTURE_MODEL} must have an entity_id`,
    );
    return { kind: "fixture", entityId: fixture.entity_id };
  }
  const testType = TEST_MODELS.get(last.model);
  if (testType !== undefined) {
    const key = `${testType}_id`;
    const article = /^[AEIOU]/.test(last.model) ? "an" : "a";
    const rule = `${article} ${last.model} must name its ${key}, and its inputs and expectations must be lists`;
    const entityId = parseOrRefuse(path, EntityReference, document[key], rule);
    const { inputs, expectations } = parseOrRefuse(path, TestDocument, document, rule);
    const hasExpectations =
      expectations !== undefined && expectations !== null && expectations.length > 0;
    const fixtureIds = inputs === undefined || inputs === null ? [] : fixtureIdsOf(inputs);
    return { kind: "test", type: testType, entityId, hasExpectations, fixtureIds };
  }
  const type = ENTITY_MODELS.get(last.model);
  if (type !== undefined) {
    const entity = parseOrRefuse(
      path,
      EntityDocument,
      document,
      `a ${last.model} must have an entity_id and a name`,
    );
    return { kind: "entity", type, entityId: entity.entity_id, name: entity.name };
  }
  return { kind: "other" };
}

export interface AffectedEntity {
  type: DataTestType;
  entityId: string;
}

// Entity ids are unique per model only, so an entity is keyed by both.
export function entityKey({ type, entityId }: AffectedEntity): string {
  return `${type}:${entityId}`;
}

function entityOf(file: ContentFile | null): AffectedEntity | null {
  return file?.kind === "entity" ? { type: file.type, entityId: file.entityId } : null;
}

function testedOf(file: ContentFile | null): AffectedEntity | null {
  return file?.kind === "test" ? { type: file.type, entityId: file.entityId } : null;
}

interface TouchedEntities {
  touched: Map<string, AffectedEntity>;
  // The entities the diff removes: in a changed file at base, in none at head.
  removed: Set<string>;
}

function touchedEntities(changes: readonly ClassifiedChange[]): TouchedEntities {
  const touched = new Map<string, AffectedEntity>();
  const atHead = new Set<string>();
  const atBase = new Set<string>();

  for (const { path, base, head } of changes) {
    // A parser that reads the file differently from Metabase (a YAML merge key, a symlink blob)
    // would otherwise turn an edited entity into a deleted one.
    if (base !== null && base.kind !== "other" && head?.kind === "other") {
      throw new ValidationError(
        `${path}: an entity, test or fixture at base no longer reads as one at head`,
        { source: path, zodIssues: [] },
      );
    }
    const headEntity = entityOf(head);
    const baseEntity = entityOf(base);
    if (headEntity !== null) {
      touched.set(entityKey(headEntity), headEntity);
      atHead.add(entityKey(headEntity));
    }
    if (baseEntity !== null) {
      atBase.add(entityKey(baseEntity));
    }
    for (const tested of [testedOf(base), testedOf(head)]) {
      if (tested !== null) {
        touched.set(entityKey(tested), tested);
      }
    }
  }

  const removed = new Set([...atBase].filter((key) => !atHead.has(key)));
  return { touched, removed };
}

// A test-only change names an entity the diff does not show; keep it unless the diff removed it.
function keptEntities({ touched, removed }: TouchedEntities): AffectedEntity[] {
  return [...touched].filter(([key]) => !removed.has(key)).map(([, entity]) => entity);
}

export function affectedEntities(changes: readonly ClassifiedChange[]): AffectedEntity[] {
  return keptEntities(touchedEntities(changes));
}

// Every file of an entity a serialized test can cover, and every such test, names its model in
// `serdes/meta`, however the YAML spells the entry (quoted, tagged, folded, on the next line), so the
// entity's model alone finds them; only a model written with an escape (`\x54ransform`), which no
// export writes, is missed. Every match is read, so the scan also reads the other content files that
// mention the word. A POSIX extended pattern, for `git grep -E`.
export const TESTED_MODEL_PATTERN = DATA_TEST_TYPES.map((type) => SERDES_MODELS[type]).join("|");

interface HeadEntities {
  byKey: Map<string, EntityFile>;
  // The entities a test with expectations at head covers, by `entityKey`.
  tested: Set<string>;
  coveredByFixture: Map<string, AffectedEntity[]>;
}

export function headEntities(files: readonly (ContentFile | null)[]): HeadEntities {
  const atHead: HeadEntities = { byKey: new Map(), tested: new Set(), coveredByFixture: new Map() };
  for (const file of files) {
    if (file?.kind === "entity") {
      atHead.byKey.set(entityKey(file), file);
    } else if (file?.kind === "test") {
      if (file.hasExpectations) {
        atHead.tested.add(entityKey(file));
      }
      for (const fixtureId of file.fixtureIds) {
        const entity = { type: file.type, entityId: file.entityId };
        const covered = atHead.coveredByFixture.get(fixtureId);
        if (covered === undefined) {
          atHead.coveredByFixture.set(fixtureId, [entity]);
        } else {
          covered.push(entity);
        }
      }
    }
  }
  return atHead;
}

interface FixtureAffectedEntity extends AffectedEntity {
  fixtureId: string;
}

// A changed fixture changes what every test at head that reads it sees, so the entities those tests
// cover are checked too, after the entities the change names. Each is named once, with the first
// changed fixture that reaches it in the order of `changes`, base side first. A test left behind by
// an entity the diff removed reaches nothing, as when the test itself changed.
export function checkedEntities(
  changes: readonly ClassifiedChange[],
  coveredByFixture: ReadonlyMap<string, readonly AffectedEntity[]>,
): (AffectedEntity | FixtureAffectedEntity)[] {
  const entities = touchedEntities(changes);
  const checked = new Map<string, AffectedEntity | FixtureAffectedEntity>(
    keptEntities(entities).map((entity) => [entityKey(entity), entity]),
  );
  for (const { base, head } of changes) {
    for (const file of [base, head]) {
      if (file?.kind !== "fixture") {
        continue;
      }
      const covered = coveredByFixture.get(file.entityId);
      if (covered === undefined) {
        continue;
      }
      for (const entity of covered) {
        const key = entityKey(entity);
        if (!checked.has(key) && !entities.removed.has(key)) {
          checked.set(key, { ...entity, fixtureId: file.entityId });
        }
      }
    }
  }
  return [...checked.values()];
}

export function missingEntityWarning(
  entity: AffectedEntity | FixtureAffectedEntity,
  head: string,
): CiWarning {
  const { type, entityId } = entity;
  const cause =
    "fixtureId" in entity
      ? `a ${type} test reading changed fixture ${entity.fixtureId}`
      : `a changed ${type} test`;
  return {
    code: `missing-${type}`,
    message: `${cause} covers ${type} ${entityId}, which is not in the repo at ${head}`,
  };
}

export const FIXTURE_FOLDER = "data_test_fixtures";

// Mirrors Metabase's `legal-top-level-paths` (src/metabase/serialization/files.clj): the top-level
// folders an import reads entity files from.
export const CONTENT_TOP_LEVEL_FOLDERS = [
  "actions",
  "channels",
  "collections",
  "custom_viz_plugins",
  "data_apps",
  FIXTURE_FOLDER,
  "databases",
  "embedding_themes",
  "glossary",
  "metabots",
  "python_libraries",
  "python-libraries",
  "osi_ai_context",
  "snippets",
  "test_suites",
  "transforms",
] as const;

const SHARED_TOP_LEVEL_FILE_NAMES = new Map<string, string>([["data_apps", "data_app.yaml"]]);

const CONTENT_FOLDERS = new Set<string>(CONTENT_TOP_LEVEL_FOLDERS);

// Mirrors Metabase's `entity-file-path?`: a `.yaml` file that is not a dotfile, under a legal
// top-level folder, named its folder's entity file when that folder is shared.
export function isContentPath(path: string): boolean {
  const slash = path.indexOf("/");
  if (slash === -1) {
    return false;
  }
  const top = path.slice(0, slash);
  const fileName = path.slice(path.lastIndexOf("/") + 1);
  if (!fileName.endsWith(".yaml") || fileName.startsWith(".") || !CONTENT_FOLDERS.has(top)) {
    return false;
  }
  const entityFileName = SHARED_TOP_LEVEL_FILE_NAMES.get(top);
  return entityFileName === undefined || entityFileName === fileName;
}

// Without it, a diff with no content file passes with an empty `checked`, as if CI had verified it.
export function noContentChangesWarning(entries: readonly DiffEntry[]): CiWarning | null {
  const touchesContent = entries.some(
    (entry) =>
      isContentPath(entry.path) || (entry.status === "renamed" && isContentPath(entry.oldPath)),
  );
  if (touchesContent) {
    return null;
  }
  return {
    code: "no-content-changes",
    message: "the change touches no Metabase content files",
  };
}

export function uncommittedContentWarning(paths: readonly string[]): CiWarning | null {
  const content = paths.filter(isContentPath);
  if (content.length === 0) {
    return null;
  }
  const summary =
    content.length === 1
      ? "1 content file has uncommitted changes"
      : `${content.length} content files have uncommitted changes`;
  return {
    code: "uncommitted-content",
    message: `${summary}, which CI does not see; it checks the committed version: ${content.join(", ")}`,
  };
}

// A file at head that the change did not touch cannot be the change's fault, so it does not stop the
// job; Metabase may still read it, and a transform or test in it goes uncounted.
export function unreadContentWarning(reasons: readonly string[]): CiWarning | null {
  if (reasons.length === 0) {
    return null;
  }
  const summary =
    reasons.length === 1
      ? "1 content file this change did not touch could not be read, so an entity or test in it went uncounted"
      : `${reasons.length} content files this change did not touch could not be read, so an entity or test in them went uncounted`;
  return { code: "unread-content", message: `${summary}: ${reasons.join("; ")}` };
}
