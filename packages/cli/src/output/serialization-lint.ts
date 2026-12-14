import type {
  SerializationLintReport,
  SerializationLintResult,
} from "@metabase/client/domain/serialization";

import { pluralize } from "./pluralize";
import type { VerdictFailure } from "./render";
import { printable } from "./table";

const DETAIL_INDENT = "    ";

function resultLines({ file, rule_id, message, detail }: SerializationLintResult): string[] {
  const head = `✗ ${printable(file)}: ${printable(message)} (${printable(rule_id)})`;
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
  if (status === "passed") {
    return `PASSED  ${files} checked`;
  }
  return `FAILED  ${pluralize(summary.errors, "error", "errors")} in ${files}`;
}

/** Each file the report faults, with the cause under it when the report has one, then `notes`, then the verdict. */
export function serializationLintLines(
  report: SerializationLintReport,
  notes: readonly string[] = [],
): string[] {
  return [...report.results.flatMap(resultLines), ...notes, footer(report)];
}
