import { z } from "zod";

export const DATA_TEST_TYPES = ["transform", "card", "segment", "measure", "action"] as const;
export const DataTestType = z.enum(DATA_TEST_TYPES);
export type DataTestType = z.infer<typeof DataTestType>;

export const DataTestTable = z
  .object({
    schema: z.string().min(1).nullable().optional(),
    name: z.string().min(1),
  })
  .loose();
export type DataTestTable = z.infer<typeof DataTestTable>;

export const DataTestColumn = z
  .object({
    name: z.string().min(1),
    cast_type: z.string().min(1),
  })
  .loose();
export type DataTestColumn = z.infer<typeof DataTestColumn>;

const DataTestCell = z.union([z.boolean(), z.number(), z.string(), z.null()]);

export const DataTestRow = z.record(z.string(), DataTestCell);
export type DataTestRow = z.infer<typeof DataTestRow>;

const DataTestSqlInput = z
  .object({
    table: DataTestTable,
    format: z.literal("sql"),
    sql: z.string().min(1),
  })
  .loose();

const DataTestRowsInput = z
  .object({
    table: DataTestTable,
    format: z.literal("rows"),
    columns: z.array(DataTestColumn).min(1),
    rows: z.array(DataTestRow),
  })
  .loose();

// The rows of a saved test fixture, named by the fixture's entity id, which a run reads as it reads
// the same rows written in the test.
const DataTestFixtureInput = z
  .object({
    table: DataTestTable,
    format: z.literal("fixture"),
    fixture_id: z.string().min(1),
  })
  .loose();

export const DataTestInput = z.discriminatedUnion("format", [
  DataTestSqlInput,
  DataTestRowsInput,
  DataTestFixtureInput,
]);
export type DataTestInput = z.infer<typeof DataTestInput>;

const DataTestEqualsSqlExpectation = z
  .object({
    type: z.literal("equals"),
    name: z.string().min(1),
    format: z.literal("sql"),
    sql: z.string().min(1),
  })
  .loose();

const DataTestEqualsRowsExpectation = z
  .object({
    type: z.literal("equals"),
    name: z.string().min(1),
    format: z.literal("rows"),
    columns: z.array(DataTestColumn).min(1),
    rows: z.array(DataTestRow),
  })
  .loose();

const DataTestEqualsExpectation = z.discriminatedUnion("format", [
  DataTestEqualsSqlExpectation,
  DataTestEqualsRowsExpectation,
]);

const DataTestEmptyExpectation = z
  .object({
    type: z.literal("empty"),
    name: z.string().min(1),
    sql: z.string().min(1),
  })
  .loose();

export const DataTestExpectation = z.discriminatedUnion("type", [
  DataTestEqualsExpectation,
  DataTestEmptyExpectation,
]);
export type DataTestExpectation = z.infer<typeof DataTestExpectation>;

export const DataTestResultColumn = z
  .object({
    name: z.string(),
    database_type: z.string(),
  })
  .loose();
export type DataTestResultColumn = z.infer<typeof DataTestResultColumn>;

const DataTestExpectationError = z
  .object({
    type: z.string(),
    message: z.string(),
  })
  .loose();

const DataTestCellMismatch = z
  .object({
    column: z.string(),
    expected: DataTestCell,
    actual: DataTestCell,
  })
  .loose();

const DataTestRowCounts = z
  .object({
    actual: z.number().int(),
    expected: z.number().int(),
  })
  .loose();

const DataTestEqualsFindings = z
  .object({
    name: z.string(),
    type: z.literal("equals"),
    status: z.enum(["passed", "failed"]),
    columns: z.array(DataTestResultColumn),
    "row-counts": DataTestRowCounts,
    "extra-rows": z.array(DataTestRow),
    "missing-rows": z.array(DataTestRow),
    "cell-mismatches": z.array(DataTestCellMismatch),
    truncated: z.number().int(),
  })
  .loose();

const DataTestEqualsError = z
  .object({
    name: z.string(),
    type: z.literal("equals"),
    status: z.literal("error"),
    error: DataTestExpectationError,
  })
  .loose();

const DataTestEqualsResult = z.discriminatedUnion("status", [
  DataTestEqualsFindings,
  DataTestEqualsError,
]);

const DataTestEmptyPassed = z
  .object({
    name: z.string(),
    type: z.literal("empty"),
    status: z.literal("passed"),
  })
  .loose();

const DataTestEmptyFailed = z
  .object({
    name: z.string(),
    type: z.literal("empty"),
    status: z.literal("failed"),
    columns: z.array(DataTestResultColumn),
    sample: z.array(DataTestRow),
    truncated: z.number().int(),
  })
  .loose();

const DataTestEmptyError = z
  .object({
    name: z.string(),
    type: z.literal("empty"),
    status: z.literal("error"),
    error: DataTestExpectationError,
  })
  .loose();

const DataTestEmptyResult = z.discriminatedUnion("status", [
  DataTestEmptyPassed,
  DataTestEmptyFailed,
  DataTestEmptyError,
]);

export const DataTestExpectationResult = z.discriminatedUnion("type", [
  DataTestEqualsResult,
  DataTestEmptyResult,
]);
export type DataTestExpectationResult = z.infer<typeof DataTestExpectationResult>;

export const DataTestRunResult = z
  .object({
    status: z.enum(["passed", "failed", "error"]),
    expectations: z.array(DataTestExpectationResult),
    tables: z.record(z.string(), z.string()),
  })
  .loose();
export type DataTestRunResult = z.infer<typeof DataTestRunResult>;

export const DataTestParameters = z.record(z.string(), DataTestCell);
export type DataTestParameters = z.infer<typeof DataTestParameters>;

// The fields every type stores beside the id of the entity it tests.
const dataTestFields = {
  id: z.number().int(),
  entity_id: z.string(),
  creator_id: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  now: z.string().nullable().default(null),
  inputs: z.array(DataTestInput),
  expectations: z.array(DataTestExpectation),
  created_at: z.string(),
  updated_at: z.string(),
};

const entityId = z.number().int();

// A saved test of each type: the shared fields, and the id of the entity it tests under that type's
// own key.
export const DATA_TEST_SCHEMAS = {
  transform: z.object({ ...dataTestFields, transform_id: entityId }).loose(),
  card: z.object({ ...dataTestFields, card_id: entityId }).loose(),
  segment: z.object({ ...dataTestFields, segment_id: entityId }).loose(),
  measure: z.object({ ...dataTestFields, measure_id: entityId }).loose(),
  action: z
    .object({ ...dataTestFields, action_id: entityId, parameters: DataTestParameters.nullable() })
    .loose(),
} satisfies Record<DataTestType, z.ZodType>;

type DataTestShapes = { [T in DataTestType]: z.infer<(typeof DATA_TEST_SCHEMAS)[T]> };
export type DataTest<T extends DataTestType = DataTestType> = DataTestShapes[T];

const ENTITY_IDS: { [T in DataTestType]: (test: DataTest<T>) => number } = {
  transform: (test) => test.transform_id,
  card: (test) => test.card_id,
  segment: (test) => test.segment_id,
  measure: (test) => test.measure_id,
  action: (test) => test.action_id,
};

/** The id of the entity a test of `type` tests. */
export function testedEntityId<T extends DataTestType>(type: T, test: DataTest<T>): number {
  return ENTITY_IDS[type](test);
}

export const DataTestCompact = z
  .object(dataTestFields)
  .pick({ id: true, name: true, description: true, now: true })
  .strip();
export type DataTestCompact = z.infer<typeof DataTestCompact>;

// The server strips a nested key it does not declare without a word, so a body closes every level
// the read schemas leave open.
const DataTestTableWrite = DataTestTable.strict();
export const DataTestColumnWrite = DataTestColumn.strict();
export type DataTestColumnWrite = z.infer<typeof DataTestColumnWrite>;

const DataTestInputWrite = z.discriminatedUnion("format", [
  DataTestSqlInput.extend({ table: DataTestTableWrite }).strict(),
  DataTestRowsInput.extend({
    table: DataTestTableWrite,
    columns: z.array(DataTestColumnWrite).min(1),
  }).strict(),
  DataTestFixtureInput.extend({ table: DataTestTableWrite }).strict(),
]);

const DataTestExpectationWrite = z.discriminatedUnion("type", [
  z.discriminatedUnion("format", [
    DataTestEqualsSqlExpectation.strict(),
    DataTestEqualsRowsExpectation.extend({
      columns: z.array(DataTestColumnWrite).min(1),
    }).strict(),
  ]),
  DataTestEmptyExpectation.strict(),
]);

/**
 * A test as a client writes it, without the entity it tests. `now` is the moment the entity reads as
 * the current time when a run compiles it, an ISO-8601 date-time with an offset; without it, the
 * entity reads the real clock. An action test takes no `now`. The server drops a key it does not
 * declare, at any level, so the map is closed here: a misspelt key is refused rather than lost.
 */
export const DataTestDefinition = z
  .object({
    name: z.string().min(1),
    description: z.string().nullable().optional(),
    now: z.iso.datetime({ offset: true }).nullable().optional(),
    inputs: z.array(DataTestInputWrite),
    expectations: z.array(DataTestExpectationWrite),
  })
  .strict();

const DATA_TEST_DEFINITIONS = {
  transform: DataTestDefinition,
  card: DataTestDefinition,
  segment: DataTestDefinition,
  measure: DataTestDefinition,
  action: DataTestDefinition.extend({
    parameters: DataTestParameters.nullable().optional(),
  }).strict(),
} satisfies Record<DataTestType, z.ZodType>;

type DataTestDefinitions = { [T in DataTestType]: z.infer<(typeof DATA_TEST_DEFINITIONS)[T]> };
export type DataTestDefinition<T extends DataTestType = DataTestType> = DataTestDefinitions[T];

type DataTestFields<T extends DataTestType> = DataTestDefinition<T> & Record<`${T}_id`, number>;

// A patch moves the test to another entity when it names one under the type's own key.
export type DataTestPatch<T extends DataTestType = DataTestType> = {
  [K in keyof DataTestFields<T>]?: DataTestFields<T>[K] | undefined;
};

export const DataTestRunStatus = z.enum(["started", "passed", "failed", "error", "timeout"]);
export type DataTestRunStatus = z.infer<typeof DataTestRunStatus>;

// The record of one run, which the run history lists. `test_id` is null once the test is deleted.
export const DataTestRun = z
  .object({
    id: z.number().int(),
    test_type: DataTestType,
    test_id: z.number().int().nullable(),
    status: DataTestRunStatus,
    start_time: z.string(),
    end_time: z.string().nullable(),
    initiated_by: z.number().int().nullable(),
    last_heartbeat: z.string(),
  })
  .loose();
export type DataTestRun = z.infer<typeof DataTestRun>;

const lastRun = { last_run: DataTestRun.nullable() };

export const DATA_TEST_WITH_LAST_RUN_SCHEMAS = {
  transform: DATA_TEST_SCHEMAS.transform.extend(lastRun),
  card: DATA_TEST_SCHEMAS.card.extend(lastRun),
  segment: DATA_TEST_SCHEMAS.segment.extend(lastRun),
  measure: DATA_TEST_SCHEMAS.measure.extend(lastRun),
  action: DATA_TEST_SCHEMAS.action.extend(lastRun),
} satisfies Record<DataTestType, z.ZodType>;

type DataTestWithLastRunShapes = {
  [T in DataTestType]: z.infer<(typeof DATA_TEST_WITH_LAST_RUN_SCHEMAS)[T]>;
};
export type DataTestWithLastRun<T extends DataTestType = DataTestType> =
  DataTestWithLastRunShapes[T];

export const DataTestRunCompact = DataTestRun.pick({
  id: true,
  test_type: true,
  test_id: true,
  initiated_by: true,
  start_time: true,
  end_time: true,
  status: true,
}).strip();
export type DataTestRunCompact = z.infer<typeof DataTestRunCompact>;

export const DataTestRunRefusal = z
  .object({
    message: z.string(),
    "error-code": z.string(),
  })
  .loose();
export type DataTestRunRefusal = z.infer<typeof DataTestRunRefusal>;

// A result stored by a server newer than this client, such as one with an expectation type added
// since, is kept as it was stored, so the run it belongs to still reads.
const DataTestRunUnreadResult = z.record(z.string(), z.unknown());

// The server answers 404 for the run of a deleted test, so a run read by id always names its test.
export const DataTestRunDetail = DataTestRun.extend({
  test_id: z.number().int(),
  result: z.union([DataTestRunResult, DataTestRunRefusal, DataTestRunUnreadResult]).nullable(),
  can_read_result: z.boolean(),
});
export type DataTestRunDetail = z.infer<typeof DataTestRunDetail>;

export const DataTestRunDetailCompact = DataTestRunDetail.pick({
  id: true,
  test_type: true,
  test_id: true,
  initiated_by: true,
  start_time: true,
  end_time: true,
  status: true,
  result: true,
  can_read_result: true,
}).strip();
export type DataTestRunDetailCompact = z.infer<typeof DataTestRunDetailCompact>;

// Every code the server publishes for a test's refusal or failed run is prefixed by its type
// (`card-test.missing-inputs`), including codes newer than this client.
export function isDataTestCode(value: string): boolean {
  return DATA_TEST_TYPES.some((type) => value.startsWith(`${type}-test.`));
}

// Each test of an ad hoc run is named by its file in the archive and the entity id it has there. A
// test file can be of a type this client does not know, so `test_type` is open.
const adhocTestRef = {
  test_type: z.string(),
  entity_id: z.string(),
  name: z.string(),
  file: z.string(),
};

// Where the entity under test came from: the archive, or the instance by its entity id.
const DataTestAdhocSubject = z
  .object({
    entity_id: z.string(),
    from: z.enum(["archive", "instance"]),
  })
  .loose();

// A test that never reached its entity, because no one holds it or the server runs no test of its
// type, names the entity without a source.
const DataTestAdhocUnreadSubject = z
  .object({
    entity_id: z.string(),
    from: z.enum(["archive", "instance"]).nullable(),
  })
  .loose();

const DataTestAdhocMissingSubject = z
  .object({
    entity_id: z.string(),
    from: z.null(),
  })
  .loose();

// `error_code` is set only on a refusal, with the code that the test type's own run endpoint gives the
// same refusal. `message` is null when the error that ended the test had none.
const DataTestAdhocError = z
  .object({
    error_code: z.string().optional(),
    message: z.string().nullable(),
  })
  .loose();

const DataTestAdhocRan = z
  .object({
    ...adhocTestRef,
    subject: DataTestAdhocSubject,
    status: z.enum(["passed", "failed"]),
    result: DataTestRunResult,
  })
  .loose();

// A test of a type the server runs no ad hoc test of is `refused` with
// `<type>-test.unsupported-test-type`.
const DataTestAdhocNotRun = z
  .object({
    ...adhocTestRef,
    subject: DataTestAdhocUnreadSubject,
    status: z.enum(["refused", "error"]),
    error: DataTestAdhocError,
  })
  .loose();

// A test whose entity neither the archive nor the instance holds.
const DataTestAdhocMissing = z
  .object({
    ...adhocTestRef,
    subject: DataTestAdhocMissingSubject,
    status: z.literal("missing"),
    error: DataTestAdhocError,
  })
  .loose();

export const DataTestAdhocResult = z.discriminatedUnion("status", [
  DataTestAdhocRan,
  DataTestAdhocNotRun,
  DataTestAdhocMissing,
]);
export type DataTestAdhocResult = z.infer<typeof DataTestAdhocResult>;

// An entity id the request picked that no test file in the archive has: it has no file, name or
// entity under test.
const DataTestAdhocUnknownTest = z
  .object({
    entity_id: z.string(),
    status: z.literal("missing"),
    error: DataTestAdhocError,
  })
  .loose();

const DataTestAdhocEntry = z.union([DataTestAdhocResult, DataTestAdhocUnknownTest]);
type DataTestAdhocEntry = z.infer<typeof DataTestAdhocEntry>;

// Only the result of a test file names its file and its entity under test. An entry that the result
// schema refused can still keep a `file` through the unknown id's loose schema.
export function isAdhocFileResult(entry: DataTestAdhocEntry): entry is DataTestAdhocResult {
  return "file" in entry && typeof entry.file === "string" && "subject" in entry;
}

// A test that caught a mutant, and the expectations of it that failed.
const DataTestMutantCatch = z
  .object({
    test_entity_id: z.string(),
    name: z.string(),
    expectations: z.array(z.string()),
  })
  .loose();

// One bug planted in an entity's query, never saved: its id, the same on every run, `<operator>@<n>`
// where n is the edited node's pre-order index, or `<operator>@<n>.<k>` when the operator edits that
// node more than one way; and the unified diff of the original against the mutant.
const mutantOf = { id: z.string(), operator: z.string(), diff: z.string() };

// A test failed against the mutant: `caught_by` names each such test.
const DataTestMutantKilled = z
  .object({ ...mutantOf, verdict: z.literal("killed"), caught_by: z.array(DataTestMutantCatch) })
  .loose();

// Every test passed against the mutant: a case no test checks.
const DataTestMutantSurvived = z.object({ ...mutantOf, verdict: z.literal("survived") }).loose();

// No test failed, and a run was refused or failed, or an expectation couldn't be evaluated, as
// `error` says. It counts for neither side.
const DataTestMutantInvalid = z
  .object({
    ...mutantOf,
    verdict: z.literal("invalid"),
    error: z.object({ message: z.string().nullable() }).loose(),
  })
  .loose();

const DataTestMutant = z.discriminatedUnion("verdict", [
  DataTestMutantKilled,
  DataTestMutantSurvived,
  DataTestMutantInvalid,
]);

// The transform a health entry is of: from the archive, with the path of its file there, or from
// the instance.
const DataTestHealthSubject = z.discriminatedUnion("from", [
  z
    .object({
      entity_id: z.string(),
      name: z.string(),
      from: z.literal("archive"),
      file: z.string(),
    })
    .loose(),
  z.object({ entity_id: z.string(), name: z.string(), from: z.literal("instance") }).loose(),
]);

const healthOf = {
  subject: DataTestHealthSubject,
  // The entity ids of the selected tests that test the subject.
  tests: z.array(z.string()),
};

// How many of the bugs planted in one entity its tests kill. `mutants` counts the mutants run, at
// most a cap, of `enumerated`. `catch_rate` is killed over killed plus survived, null when both are 0.
const DataTestHealthMeasured = z
  .object({
    ...healthOf,
    status: z.literal("measured"),
    enumerated: z.number().int(),
    mutants: z.number().int(),
    killed: z.number().int(),
    survived: z.number().int(),
    invalid: z.number().int(),
    catch_rate: z.number().nullable(),
    results: z.array(DataTestMutant),
  })
  .loose();

// An entity no bug was planted in, with the reason. `baseline-not-green`: its tests don't all pass.
// `not-native-sql` and `unparseable`: its query isn't native SQL, or is SQL with variables, or
// doesn't parse.
// `mutants-failed`: Metabase could not make the mutants, for another reason. `control-not-green`:
// its control run didn't pass. `time-budget`: the request's time for health ran out before it.
const DataTestHealthNotMeasured = z
  .object({
    ...healthOf,
    status: z.literal("not_measured"),
    reason: z
      .object({
        code: z.enum([
          "baseline-not-green",
          "not-native-sql",
          "unparseable",
          "mutants-failed",
          "control-not-green",
          "time-budget",
        ]),
        message: z.string(),
      })
      .loose(),
  })
  .loose();

export const DataTestHealth = z.discriminatedUnion("status", [
  DataTestHealthMeasured,
  DataTestHealthNotMeasured,
]);
export type DataTestHealth = z.infer<typeof DataTestHealth>;

// The answer of an ad hoc run, which the server records nowhere: one result per test file, sorted by
// file, then one per picked entity id that no test file has, in the order picked. `passed` when no
// result is anything else, which holds too when the archive holds no test. `health` is there only
// when the run asked for it.
export const DataTestAdhocRun = z
  .object({
    status: z.enum(["passed", "failed"]),
    results: z.array(DataTestAdhocEntry),
    health: z.array(DataTestHealth).optional(),
  })
  .loose();
export type DataTestAdhocRun = z.infer<typeof DataTestAdhocRun>;

// A server that ignores `health` answers without it, which must not read as a run with no health.
export const DataTestAdhocRunWithHealth = DataTestAdhocRun.extend({
  health: z.array(DataTestHealth),
});
