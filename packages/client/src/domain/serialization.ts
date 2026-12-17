import { z } from "zod";

import { LintRule, LintRuleId, LintStatus } from "./lint";

export const SerializationLintResult = z
  .object({
    rule_id: LintRuleId,
    file: z.string(),
    message: z.string(),
    detail: z.string().nullable(),
  })
  .loose();
export type SerializationLintResult = z.infer<typeof SerializationLintResult>;

export const SerializationLintSummary = z
  .object({
    errors: z.number().int().nonnegative(),
    warnings: z.number().int().nonnegative(),
    files: z.number().int().nonnegative(),
  })
  .loose();
export type SerializationLintSummary = z.infer<typeof SerializationLintSummary>;

export const SerializationLintReport = z
  .object({
    status: LintStatus,
    summary: SerializationLintSummary,
    rules: z.record(LintRuleId, LintRule),
    results: z.array(SerializationLintResult),
  })
  .loose();
export type SerializationLintReport = z.infer<typeof SerializationLintReport>;

// The glob patterns, from the root of a repository, of the files serialization reads as entity
// files.
export const SerializationEntityFilePatterns = z.array(z.string());
export type SerializationEntityFilePatterns = z.infer<typeof SerializationEntityFilePatterns>;
