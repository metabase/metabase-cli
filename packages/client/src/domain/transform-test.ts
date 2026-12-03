import { z } from "zod";

import type { InputGate } from "../version/input-gates";
import { gateInput } from "../version/input-gate-registry";

export const TransformTestTable = z
  .object({
    schema: z.string().min(1).nullable().optional(),
    name: z.string().min(1),
  })
  .loose();
export type TransformTestTable = z.infer<typeof TransformTestTable>;

export const TransformTestColumn = z
  .object({
    name: z.string().min(1),
    cast_type: z.string().min(1),
  })
  .loose();
export type TransformTestColumn = z.infer<typeof TransformTestColumn>;

const TransformTestCell = z.union([z.boolean(), z.number(), z.string(), z.null()]);

export const TransformTestRow = z.record(z.string(), TransformTestCell);
export type TransformTestRow = z.infer<typeof TransformTestRow>;

const TransformTestSqlInput = z
  .object({
    table: TransformTestTable,
    format: z.literal("sql"),
    sql: z.string().min(1),
  })
  .loose();

const TransformTestRowsInput = z
  .object({
    table: TransformTestTable,
    format: z.literal("rows"),
    columns: z.array(TransformTestColumn).min(1),
    rows: z.array(TransformTestRow),
  })
  .loose();

export const TransformTestInput = z.discriminatedUnion("format", [
  TransformTestSqlInput,
  TransformTestRowsInput,
]);
export type TransformTestInput = z.infer<typeof TransformTestInput>;

const TransformTestEqualsSqlExpectation = z
  .object({
    type: z.literal("equals"),
    name: z.string().min(1),
    format: z.literal("sql"),
    sql: z.string().min(1),
  })
  .loose();

const TransformTestEqualsRowsExpectation = z
  .object({
    type: z.literal("equals"),
    name: z.string().min(1),
    format: z.literal("rows"),
    columns: z.array(TransformTestColumn).min(1),
    rows: z.array(TransformTestRow),
  })
  .loose();

const TransformTestEqualsExpectation = z.discriminatedUnion("format", [
  TransformTestEqualsSqlExpectation,
  TransformTestEqualsRowsExpectation,
]);

const TransformTestEmptyExpectation = z
  .object({
    type: z.literal("empty"),
    name: z.string().min(1),
    sql: z.string().min(1),
  })
  .loose();

export const TransformTestExpectation = z.discriminatedUnion("type", [
  TransformTestEqualsExpectation,
  TransformTestEmptyExpectation,
]);
export type TransformTestExpectation = z.infer<typeof TransformTestExpectation>;

// The server strips a nested key it does not declare without a word, so a body closes every level
// the read schemas leave open.
const TransformTestTableWrite = TransformTestTable.strict();
const TransformTestColumnWrite = TransformTestColumn.strict();

const TransformTestInputWrite = z.discriminatedUnion("format", [
  TransformTestSqlInput.extend({ table: TransformTestTableWrite }).strict(),
  TransformTestRowsInput.extend({
    table: TransformTestTableWrite,
    columns: z.array(TransformTestColumnWrite).min(1),
  }).strict(),
]);

const TransformTestExpectationWrite = z.discriminatedUnion("type", [
  z.discriminatedUnion("format", [
    TransformTestEqualsSqlExpectation.strict(),
    TransformTestEqualsRowsExpectation.extend({
      columns: z.array(TransformTestColumnWrite).min(1),
    }).strict(),
  ]),
  TransformTestEmptyExpectation.strict(),
]);

export const TransformTest = z
  .object({
    id: z.number().int(),
    entity_id: z.string(),
    transform_id: z.number().int(),
    creator_id: z.number().int(),
    name: z.string(),
    description: z.string().nullable(),
    inputs: z.array(TransformTestInput),
    expectations: z.array(TransformTestExpectation),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .loose();
export type TransformTest = z.infer<typeof TransformTest>;

export const TransformTestCompact = TransformTest.pick({
  id: true,
  transform_id: true,
  name: true,
  description: true,
}).strip();
export type TransformTestCompact = z.infer<typeof TransformTestCompact>;

// The moment the transform reads as the current time, as an ISO-8601 date-time with an offset;
// `null` reads the real clock. A server without the feature drops the key from the body unread, which
// for `null` is what was asked, so the client refuses only a moment there.
export const TRANSFORM_TEST_NOW_GATE: InputGate = {
  feature: "transformTestNow",
  effect: "needs",
  when: { kind: "nonNull" },
};

const TransformTestNowInput = gateInput(
  z.iso.datetime({ offset: true }).nullable().optional(),
  TRANSFORM_TEST_NOW_GATE,
);

/**
 * The server drops a key its schema does not declare without a word, at any level, so a misspelled
 * key would be lost. Refusing it here names the key instead: a body cloned from `get` has to shed
 * `id`, `entity_id`, `creator_id`, `created_at`, `updated_at` and `last_run` before it can be sent
 * back.
 */
export const TransformTestCreateInput = z
  .object({
    transform_id: z.number().int().positive(),
    name: z.string().min(1),
    description: z.string().nullable().optional(),
    inputs: z.array(TransformTestInputWrite),
    expectations: z.array(TransformTestExpectationWrite),
    now: TransformTestNowInput,
  })
  .strict();
export type TransformTestCreateInput = z.infer<typeof TransformTestCreateInput>;

/** Closed for the same reason as [[TransformTestCreateInput]]; every field is optional. */
export const TransformTestUpdateInput = z
  .object({
    transform_id: z.number().int().positive().optional(),
    name: z.string().min(1).optional(),
    description: z.string().nullable().optional(),
    inputs: z.array(TransformTestInputWrite).optional(),
    expectations: z.array(TransformTestExpectationWrite).optional(),
    now: TransformTestNowInput,
  })
  .strict();
export type TransformTestUpdateInput = z.infer<typeof TransformTestUpdateInput>;

export const TransformTestResultColumn = z
  .object({
    name: z.string(),
    database_type: z.string(),
  })
  .loose();
export type TransformTestResultColumn = z.infer<typeof TransformTestResultColumn>;

const TransformTestExpectationError = z
  .object({
    type: z.string(),
    message: z.string(),
  })
  .loose();

const TransformTestCellMismatch = z
  .object({
    column: z.string(),
    expected: TransformTestCell,
    actual: TransformTestCell,
  })
  .loose();

const TransformTestRowCounts = z
  .object({
    actual: z.number().int(),
    expected: z.number().int(),
  })
  .loose();

const TransformTestEqualsFindings = z
  .object({
    name: z.string(),
    type: z.literal("equals"),
    status: z.enum(["passed", "failed"]),
    columns: z.array(TransformTestResultColumn),
    "row-counts": TransformTestRowCounts,
    "extra-rows": z.array(TransformTestRow),
    "missing-rows": z.array(TransformTestRow),
    "cell-mismatches": z.array(TransformTestCellMismatch),
    truncated: z.number().int(),
  })
  .loose();

const TransformTestEqualsError = z
  .object({
    name: z.string(),
    type: z.literal("equals"),
    status: z.literal("error"),
    error: TransformTestExpectationError,
  })
  .loose();

const TransformTestEqualsResult = z.discriminatedUnion("status", [
  TransformTestEqualsFindings,
  TransformTestEqualsError,
]);

const TransformTestEmptyPassed = z
  .object({
    name: z.string(),
    type: z.literal("empty"),
    status: z.literal("passed"),
  })
  .loose();

const TransformTestEmptyFailed = z
  .object({
    name: z.string(),
    type: z.literal("empty"),
    status: z.literal("failed"),
    columns: z.array(TransformTestResultColumn),
    sample: z.array(TransformTestRow),
    truncated: z.number().int(),
  })
  .loose();

const TransformTestEmptyError = z
  .object({
    name: z.string(),
    type: z.literal("empty"),
    status: z.literal("error"),
    error: TransformTestExpectationError,
  })
  .loose();

const TransformTestEmptyResult = z.discriminatedUnion("status", [
  TransformTestEmptyPassed,
  TransformTestEmptyFailed,
  TransformTestEmptyError,
]);

export const TransformTestExpectationResult = z.discriminatedUnion("type", [
  TransformTestEqualsResult,
  TransformTestEmptyResult,
]);
export type TransformTestExpectationResult = z.infer<typeof TransformTestExpectationResult>;

export const TransformTestRunResult = z
  .object({
    status: z.enum(["passed", "failed", "error"]),
    expectations: z.array(TransformTestExpectationResult),
    tables: z.record(z.string(), z.string()),
  })
  .loose();
export type TransformTestRunResult = z.infer<typeof TransformTestRunResult>;

// Each server sends only its own codes: `transform-failed` up to Metabase 65, `query-failed` and
// the codes after it from 66.
export const TransformTestRefusalCode = z.enum([
  "transform-test.unknown-column",
  "transform-test.ambiguous-column",
  "transform-test.missing-inputs",
  "transform-test.unused-inputs",
  "transform-test.duplicate-input-table",
  "transform-test.unparseable-source",
  "transform-test.unremapped-reference",
  "transform-test.unsupported-transform",
  "transform-test.unsupported-driver",
  "transform-test.transform-failed",
  "transform-test.setup-failed",
  "transform-test.expectation-failed",
  "transform-test.unsupported-format",
  "transform-test.query-failed",
  "transform-test.duplicate-output-columns",
  "transform-test.uncompilable-subject",
  "transform-test.archived-subject",
  "transform-test.missing-input-columns",
  "transform-test.no-expectations",
  "transform-test.unknown-placeholder",
  "transform-test.colliding-columns",
  "transform-test.now-on-native-sql",
]);
export type TransformTestRefusalCode = z.infer<typeof TransformTestRefusalCode>;

export function isTransformTestRefusalCode(value: string): value is TransformTestRefusalCode {
  return TransformTestRefusalCode.safeParse(value).success;
}

const TRANSFORM_TEST_CODE_PREFIX = "transform-test.";

// Every code the server publishes for transform testing, including ones newer than
// `TransformTestRefusalCode`.
export function isTransformTestCode(value: string): boolean {
  return value.startsWith(TRANSFORM_TEST_CODE_PREFIX);
}
