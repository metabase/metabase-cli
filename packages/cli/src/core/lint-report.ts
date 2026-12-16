import type {
  LintEntity,
  LintReport,
  LintResult,
  LintSeverity,
} from "@metabase/client/domain/lint";
import { ResponseShapeError } from "@metabase/client/errors";

export function resultSeverity(
  report: Pick<LintReport, "rules">,
  result: Pick<LintResult, "rule_id">,
): LintSeverity {
  const rule = report.rules[result.rule_id];
  if (rule === undefined) {
    throw new ResponseShapeError(`Lint report from Metabase is missing rule ${result.rule_id}.`, {
      kind: "decoded",
      source: "lint report rules",
      value: result.rule_id,
    });
  }
  return rule.severity;
}

export function reportEntity(report: LintReport, entityId: string): LintEntity {
  const entity = report.entities[entityId];
  if (entity === undefined) {
    throw new ResponseShapeError(`Lint report from Metabase is missing entity ${entityId}.`, {
      kind: "decoded",
      source: "lint report entities",
      value: entityId,
    });
  }
  return entity;
}

export function resultsByEntity(results: readonly LintResult[]): Map<string, LintResult[]> {
  const groups = new Map<string, LintResult[]>();
  for (const result of results) {
    const group = groups.get(result.entity_id);
    if (group === undefined) {
      groups.set(result.entity_id, [result]);
    } else {
      group.push(result);
    }
  }
  return groups;
}
