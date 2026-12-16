import type { LintSeverity } from "@metabase/client/domain/lint";
import type {
  SerializationLintReport,
  SerializationLintResult,
} from "@metabase/client/domain/serialization";

import { resultSeverity } from "../core/lint-report";
import { pluralize } from "./pluralize";
import type { VerdictFailure } from "./render";
import { printable } from "./table";

const DETAIL_INDENT = "    ";
const SEVERITY_MARK: Readonly<Record<LintSeverity, string>> = { error: "✗", warning: "!" };

function resultLines(report: SerializationLintReport, result: SerializationLintResult): string[] {
  const { file, rule_id, message, detail } = result;
  const mark = SEVERITY_MARK[resultSeverity(report, result)];
  const head = `${mark} ${printable(file)}: ${printable(message)} (${printable(rule_id)})`;
  return detail === null ? [head] : [head, `${DETAIL_INDENT}${printable(detail)}`];
}

/** What a failed report of `check`, the command that made it, is thrown with, or null for a passed one. */
export function serializationCheckFailure(
  check: string,
  report: SerializationLintReport,
): VerdictFailure | null {
  if (report.status === "passed") {
    return null;
  }
  const failed = `${check} failed: ${pluralize(report.summary.errors, "error", "errors")}`;
  return (oversize) =>
    oversize === null ? failed : `${failed}. The report was not printed: ${oversize}`;
}

function footer({ status, summary }: SerializationLintReport): string {
  const files = pluralize(summary.files, "file", "files");
  const warnings = summary.warnings > 0 ? pluralize(summary.warnings, "warning", "warnings") : null;
  if (status === "passed") {
    return warnings === null ? `PASSED  ${files} checked` : `PASSED  ${warnings} in ${files}`;
  }
  const counts = [pluralize(summary.errors, "error", "errors"), warnings].filter((c) => c !== null);
  return `FAILED  ${counts.join(", ")} in ${files}`;
}

/**
 * Each file the report faults, marked as an error or a warning, with the cause under it when the
 * report has one, then `notes`, then the verdict.
 */
export function serializationLintLines(
  report: SerializationLintReport,
  notes: readonly string[] = [],
): string[] {
  return [
    ...report.results.flatMap((result) => resultLines(report, result)),
    ...notes,
    footer(report),
  ];
}
