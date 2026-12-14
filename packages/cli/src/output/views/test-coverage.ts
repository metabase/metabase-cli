import { type CoverageEntity, CoverageKind, TestCoverage } from "../../core/test-coverage";
import { pluralize } from "../pluralize";
import { printable, renderTable } from "../table";
import type { ColumnDef, ResourceView } from "../view";

export const testCoverageView: ResourceView<TestCoverage> = {
  compactPick: TestCoverage,
  tableColumns: [{ key: "summary", label: "Summary" }],
};

// The test count, with how many of them did not pass by their newest run's status.
function testsCell(entity: CoverageEntity): string {
  const notPassed = new Map<string, number>();
  for (const { status } of entity.tests) {
    if (status !== "passed") {
      notPassed.set(status, (notPassed.get(status) ?? 0) + 1);
    }
  }
  const counts = [...notPassed].map(([status, n]) => `${n} ${status}`);
  if (counts.length === 0) {
    return String(entity.test_count);
  }
  return `${entity.test_count} (${counts.join(", ")})`;
}

const ENTITY_COLUMNS: ColumnDef<CoverageEntity>[] = [
  { key: "status", label: "Status" },
  { key: "ref", label: "Entity" },
  { key: "kind", label: "Kind" },
  { key: "name", label: "Name" },
  { key: "tests", label: "Tests", value: testsCell },
];

function summaryLine({ app, summary }: TestCoverage): string {
  const { entities, covered, tests, passing, failing, unrun } = summary;
  const appText = `${printable(app.name)} (${printable(app.slug)})`;
  const coverage = `${covered} of ${pluralize(entities, "entity", "entities")} covered by ${pluralize(tests, "test", "tests")}`;
  if (tests === 0) {
    return `${appText}: ${coverage}`;
  }
  return `${appText}: ${coverage}: ${passing} passing, ${failing} failing, ${unrun} unrun`;
}

// Covered out of all, per kind: `transform 9/10, metric 0/2`.
function kindLine({ summary }: TestCoverage): string {
  return CoverageKind.options
    .flatMap((kind) => {
      const counts = summary.by_kind[kind];
      return counts === undefined ? [] : [`${kind} ${counts.covered}/${counts.entities}`];
    })
    .join(", ");
}

export function testCoverageText(report: TestCoverage): string {
  if (report.entities.length === 0) {
    return summaryLine(report);
  }
  return [summaryLine(report), kindLine(report), renderTable(report.entities, ENTITY_COLUMNS)].join(
    "\n",
  );
}
