import { z } from "zod";

import { DATA_TEST_SCHEMAS, DataTestDefinition } from "./data-test";

export const TransformTest = DATA_TEST_SCHEMAS.transform;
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
export const TransformTestCreateInput = DataTestDefinition.extend({
  transform_id: z.number().int().positive(),
}).strict();
export type TransformTestCreateInput = z.infer<typeof TransformTestCreateInput>;

/** Closed for the same reason as [[TransformTestCreateInput]]; every field is optional. */
export const TransformTestUpdateInput = TransformTestCreateInput.partial().strict();
export type TransformTestUpdateInput = z.infer<typeof TransformTestUpdateInput>;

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
