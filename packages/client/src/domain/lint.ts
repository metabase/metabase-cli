import { z } from "zod";

export const LintStatus = z.enum(["passed", "failed"]);
export type LintStatus = z.infer<typeof LintStatus>;

export const LintSeverity = z.enum(["error", "warning"]);
export type LintSeverity = z.infer<typeof LintSeverity>;

// `entity_id` and `name` are null when the cause no longer exists; `entity_id` is always null for a table.
export const LintCause = z
  .object({
    type: z.string(),
    id: z.number().int(),
    entity_id: z.string().nullable(),
    name: z.string().nullable(),
  })
  .loose();
export type LintCause = z.infer<typeof LintCause>;

// A rule id, an entity type and a cause type are open strings, not pinned enums: the server's sets
// are meant to grow, and the report describes itself, so one that names a value this client has not
// seen still parses. `status` and `severity` stay pinned, because the verdict is read from them.
export const LintRuleId = z.string();
export type LintRuleId = z.infer<typeof LintRuleId>;

export const LintResult = z
  .object({
    rule_id: LintRuleId,
    entity_id: z.string(),
    message: z.string(),
    detail: z.string().nullable(),
    cause: LintCause.nullable(),
  })
  .loose();
export type LintResult = z.infer<typeof LintResult>;

export const LintRule = z
  .object({
    severity: LintSeverity,
    description: z.string(),
  })
  .loose();
export type LintRule = z.infer<typeof LintRule>;

export const LintEntity = z
  .object({
    id: z.number().int(),
    type: z.string(),
    data: z
      .object({
        name: z.string(),
        collection_id: z.number().int().nullable(),
      })
      .loose(),
  })
  .loose();
export type LintEntity = z.infer<typeof LintEntity>;

export const LintSummary = z
  .object({
    errors: z.number().int().nonnegative(),
    warnings: z.number().int().nonnegative(),
    entities: z.number().int().nonnegative(),
  })
  .loose();
export type LintSummary = z.infer<typeof LintSummary>;

export const LintReport = z
  .object({
    status: LintStatus,
    summary: LintSummary,
    entities: z.record(z.string(), LintEntity),
    rules: z.record(LintRuleId, LintRule),
    results: z.array(LintResult),
  })
  .loose();
export type LintReport = z.infer<typeof LintReport>;
