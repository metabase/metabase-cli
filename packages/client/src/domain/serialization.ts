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

// The file an export writes at `path` for the archive's file at `source`: an entity's YAML for its
// entity file, and a file an entity keeps beside it, such as a data app's bundle, for that file.
export const SerializationNormalizedFile = z
  .object({ source: z.string(), path: z.string(), content: z.string() })
  .loose();
export type SerializationNormalizedFile = z.infer<typeof SerializationNormalizedFile>;

export const SerializationNormalizeReport = SerializationLintReport.extend({
  files: z.array(SerializationNormalizedFile),
});
export type SerializationNormalizeReport = z.infer<typeof SerializationNormalizeReport>;
