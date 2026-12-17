import { ConfigError } from "@metabase/client/errors";

import {
  CoverageEntity,
  CoverageKind,
  type CoverageRow,
  type TestCoverage,
} from "../../core/test-coverage";
import { itemOversizeMessage } from "../notice";
import { pluralize } from "../pluralize";
import { renderListWithExtras, writeText } from "../render";
import { printable } from "../table";
import type { ListOptions } from "../types";
import type { ResourceView } from "../view";
import { windowList } from "../window";

function testsCell(row: CoverageRow): string {
  const notPassed = new Map<string, number>();
  for (const { status } of row.tests) {
    if (status !== "passed") {
      notPassed.set(status, (notPassed.get(status) ?? 0) + 1);
    }
  }
  const counts = [...notPassed].map(([status, n]) => `${n} ${status}`);
  if (counts.length === 0) {
    return String(row.test_count);
  }
  return `${row.test_count} (${counts.join(", ")})`;
}

export const testCoverageView: ResourceView<CoverageRow> = {
  compactPick: CoverageEntity,
  tableColumns: [
    { key: "status", label: "Status" },
    { key: "ref", label: "Entity" },
    { key: "kind", label: "Kind" },
    { key: "name", label: "Name" },
    { key: "tests", label: "Tests", value: testsCell },
  ],
};

// `5 passing, 3 failing`, leaving out the counts that are 0.
function nonZero(counts: ReadonlyArray<readonly [string, number]>): string {
  return counts
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${n} ${label}`)
    .join(", ");
}

function entityLine({ scope, summary }: TestCoverage): string {
  const { total, covered, passing, failing, unrun, uncovered } = summary.entities;
  const head = `${printable(scope.name)} (${scope.type}:${scope.id}): ${covered} of ${pluralize(total, "entity", "entities")} covered`;
  const statuses = nonZero([
    ["passing", passing],
    ["failing", failing],
    ["unrun", unrun],
    ["uncovered", uncovered],
  ]);
  return statuses === "" ? head : `${head}: ${statuses}`;
}

function testLine({ summary }: TestCoverage): string {
  const { total, ...byStatus } = summary.tests;
  return `${pluralize(total, "test", "tests")}: ${nonZero(Object.entries(byStatus))}`;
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

function testCoverageHeader(report: TestCoverage): string {
  if (report.summary.entities.total === 0) {
    return entityLine(report);
  }
  const lines = [entityLine(report)];
  if (report.summary.tests.total > 0) {
    lines.push(testLine(report));
  }
  lines.push(kindLine(report));
  return lines.join("\n");
}

const BESIDE_OVERSIZE_HINT =
  "raise the cap with --max-bytes <n>: the name of the entity the report starts from alone passes it";

/**
 * Print the report within `--max-bytes`: in text, the header lines and then the rows; in JSON, the
 * envelope with `scope` and `summary` beside the rows. A server's entity name has no length bound,
 * so what prints beside the rows counts against the cap too, and a cap it alone passes is refused.
 */
export function renderTestCoverage(report: TestCoverage, opts: ListOptions): void {
  const extras = { scope: report.scope, summary: report.summary };
  const json = opts.format === "json";
  const beside = json
    ? JSON.stringify({ ...windowList([], opts.range), ...extras })
    : testCoverageHeader(report);
  const besideBytes = Buffer.byteLength(beside, "utf8");
  const capped = opts.maxBytes > 0;
  if (capped && besideBytes >= opts.maxBytes) {
    throw new ConfigError(itemOversizeMessage(besideBytes, opts.maxBytes, BESIDE_OVERSIZE_HINT));
  }
  if (!json) {
    writeText(beside);
  }
  const rowBytes = capped && !json ? opts.maxBytes - besideBytes : opts.maxBytes;
  renderListWithExtras(windowList(report.rows, opts.range), extras, testCoverageView, {
    ...opts,
    maxBytes: rowBytes,
  });
}
