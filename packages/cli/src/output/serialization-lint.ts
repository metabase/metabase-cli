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

/** What `check`, the command that failed, is thrown with, for the failure `cause`. */
export function serializationFailure(check: string, cause: string): VerdictFailure {
  const failed = `${check} failed: ${cause}`;
  return (oversize) =>
    oversize === null ? failed : `${failed}. The report was not printed: ${oversize}`;
}

/** What a failed report of `check`, the command that made it, is thrown with, or null for a passed one. */
export function serializationCheckFailure(
  check: string,
  report: SerializationLintReport,
): VerdictFailure | null {
  if (report.status === "passed") {
    return null;
  }
  return serializationFailure(check, pluralize(report.summary.errors, "error", "errors"));
}

function footer({ status, summary }: SerializationLintReport): string {
  const files = pluralize(summary.files, "file", "files");
  if (status === "passed") {
    return `PASSED  ${files} checked`;
  }
  return `FAILED  ${pluralize(summary.errors, "error", "errors")} in ${files}`;
}

/** Each file the report faults, with the cause under it when the report has one, then the verdict. */
export function serializationLintLines(report: SerializationLintReport): string[] {
  return [...report.results.flatMap(resultLines), footer(report)];
}
