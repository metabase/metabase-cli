import { type DoctorCheck, DoctorReport, DoctorStatus } from "../core/doctor";
import { keyValueLines } from "./render";
import type { ResourceView } from "./view";

const FIX_INDENT = "  ";
const STATUS_WIDTH = Math.max(...DoctorStatus.options.map((status) => status.length));

export const doctorReportView: ResourceView<DoctorCheck[]> = {
  compactPick: DoctorReport,
  tableColumns: [],
};

// A line per check, then the fix for each warning and failure.
export function doctorReportLines(checks: readonly DoctorCheck[]): string[] {
  const lines = keyValueLines(
    checks.map((entry) => [`${entry.status.padEnd(STATUS_WIDTH)}  ${entry.check}`, entry.detail]),
  );
  const fixes = checks.flatMap(({ check, fix }) => (fix === null ? [] : [[check, fix] as const]));
  if (fixes.length === 0) {
    return lines;
  }
  const fixLines = keyValueLines(fixes).map((line) => `${FIX_INDENT}${line}`);
  return [...lines, "", "Fixes:", ...fixLines];
}
