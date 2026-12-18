import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { DataTestRow, DataTestRunResult } from "@metabase/client/domain/data-test";
import type { LintReport } from "@metabase/client/domain/lint";
import { parseJson } from "@metabase/client/json";

import { brokenRefChecks } from "../core/ci-broken-refs";
import { type CiEventBody, CiEvent, createEmitter } from "../core/ci-events";
import { DEFAULT_MAX_ROWS, ciEventLines } from "./ci-run";

// The events of a real failing `mb ci run`, with `v`, `mode` and `skipped` written by hand: a transform's
// bug broke one expectation of its test, and a saved question reads a missing table.
const RED_RUN_PATH = join(dirname(fileURLToPath(import.meta.url)), "ci-run.red-run.ndjson");

const BASE = "0c9c8393f4f88f11d1e035fe05c90e3a70c21cfd";
const HEAD = "eff94588cbd7431f1f751ce92ed2c9c70bd3957b";

function textLines(events: readonly CiEvent[], maxRows: number): string[] {
  return events.flatMap((event) => ciEventLines(event, maxRows));
}

function render(bodies: readonly CiEventBody[], maxRows: number): string[] {
  const events: CiEvent[] = [];
  const emit = createEmitter({
    job: "job-1",
    now: () => new Date("2026-10-27T12:00:00.000Z"),
    write: (event) => events.push(event),
  });
  for (const body of bodies) {
    emit(body);
  }
  return textLines(events, maxRows);
}

function jobStart(checked: number): CiEventBody {
  return {
    type: "job.start",
    v: 4,
    mode: "branch",
    snapshot: { base: BASE, head: HEAD },
    checked: Array.from({ length: checked }, (_, index) => ({
      type: "transform" as const,
      entity_id: `eid-${index}`,
      name: `transform_${index}`,
    })),
    warnings: [],
  };
}

const CARD_ID = "Cd7kW2pLmX7sYb4nC8dE1";
const ESC = "\u001b";
// Erases the line, returns to its start, writes a verdict, hides what follows, and adds a line.
const FORGED_LINE = `${ESC}[2K\rPASSED (exit 0)${ESC}[8m\n  ✓ card "fine"`;
const ESCAPED_FORGED_LINE = String.raw`\u001b[2K\u000dPASSED (exit 0)\u001b[8m\u000a  ✓ card "fine"`;

const CLEAN_INSTANCE: CiEventBody = {
  type: "check.result",
  stage: "lint",
  check: { kind: "broken-refs", id: "instance", label: "Entities on the instance" },
  verdict: "passed",
  warnings: [],
  ms: 0,
  detail: { errors: 0, warnings: 0, entities: 0 },
};

function unitCheck(verdict: "passed" | "failed", detail: DataTestRunResult): CiEventBody {
  return {
    type: "check.result",
    stage: "unit",
    check: { kind: "transform-test", id: "1", label: "orders: order rules" },
    verdict,
    warnings: [],
    ms: 250,
    detail,
  };
}

function equalsFailure(
  missing: DataTestRow[],
  extra: DataTestRow[],
  truncated: number,
): DataTestRunResult {
  return {
    status: "failed",
    tables: {},
    expectations: [
      {
        name: "one row per order",
        type: "equals",
        status: "failed",
        columns: [
          { name: "id", database_type: "int8" },
          { name: "status", database_type: "text" },
        ],
        "row-counts": { actual: extra.length, expected: missing.length },
        "missing-rows": missing,
        "extra-rows": extra,
        "cell-mismatches": [],
        truncated,
      },
    ],
  };
}

describe("ciEventLines", () => {
  it("renders a real failing run, pairing each missing row with the extra row of its key", () => {
    const events = readFileSync(RED_RUN_PATH, "utf8")
      .trimEnd()
      .split("\n")
      .map((line) => parseJson(line, CiEvent));

    expect(textLines(events, DEFAULT_MAX_ROWS)).toEqual([
      "mb ci run  base 309f2a9  head f33ad9b  1 entity checked",
      "lint",
      '  ✗ card "Order totals by day"',
      "      missing-table-alias  Native SQL reads order_totalz, which no known table matches",
      "unit",
      "  ✗ Order totals: total adds tax  224ms",
      "      ✗ total is subtotal plus tax  2 rows, expected 2",
      "          missing  id=1  order_total=110",
      "          extra    id=1  order_total=90",
      "          missing  id=2  order_total=44",
      "          extra    id=2  order_total=36",
      "      ✓ id is unique",
      "FAILED  fix what the failed checks name (exit 1)",
    ]);
  });

  it("renders a passing job as one line per check, without the passed test's expectations", () => {
    const passed: DataTestRunResult = {
      status: "passed",
      tables: {},
      expectations: [{ name: "order_id is unique", type: "empty", status: "passed" }],
    };

    expect(
      render(
        [
          jobStart(2),
          { type: "stage.start", stage: "lint" },
          CLEAN_INSTANCE,
          { type: "stage.end", stage: "lint", status: "passed", stopped: null, skipped: null },
          { type: "stage.start", stage: "unit" },
          unitCheck("passed", passed),
          { type: "stage.end", stage: "unit", status: "passed", stopped: null, skipped: null },
          { type: "job.end", state: "passed", counts: { checks: 2, warnings: 0 } },
        ],
        DEFAULT_MAX_ROWS,
      ),
    ).toEqual([
      "mb ci run  base 0c9c839  head eff9458  2 entities checked",
      "lint",
      "  ✓ Entities on the instance",
      "unit",
      "  ✓ orders: order rules  250ms",
      "PASSED (exit 0)",
    ]);
  });

  it("renders a refused test with Metabase's message and ends ERRORED", () => {
    expect(
      render(
        [
          { type: "stage.start", stage: "unit" },
          {
            type: "check.result",
            stage: "unit",
            check: { kind: "transform-test", id: "4", label: "orders: order rules" },
            verdict: "refused",
            warnings: [],
            ms: 1250,
            detail: {
              error_code: "transform-test.unknown-column",
              message: "input orders has no column named total",
            },
          },
          { type: "stage.end", stage: "unit", status: "errored", stopped: null, skipped: null },
          { type: "job.end", state: "errored", counts: { checks: 1, warnings: 0 } },
        ],
        DEFAULT_MAX_ROWS,
      ),
    ).toEqual([
      "unit",
      "  ! orders: order rules  refused  1.3s",
      "      input orders has no column named total",
      "ERRORED  fix the test or the setup (exit 1)",
    ]);
  });

  it("renders a test run's HTTP failure as an error with the status", () => {
    expect(
      render(
        [
          {
            type: "check.result",
            stage: "unit",
            check: { kind: "transform-test", id: "4", label: "orders: order rules" },
            verdict: "error",
            warnings: [],
            ms: 1250,
            detail: { error_code: "ci.http-error", status: 503, message: "Service Unavailable" },
          },
        ],
        DEFAULT_MAX_ROWS,
      ),
    ).toEqual(["  ! orders: order rules  error  1.3s", "      Service Unavailable (HTTP 503)"]);
  });

  it("renders a skipped stage with its reason", () => {
    expect(
      render(
        [
          { type: "stage.start", stage: "lint" },
          {
            type: "stage.end",
            stage: "lint",
            status: "passed",
            stopped: null,
            skipped: { code: "ci.lint-unsupported", message: "no lint report" },
          },
        ],
        DEFAULT_MAX_ROWS,
      ),
    ).toEqual(["lint", "lint  skipped: no lint report (ci.lint-unsupported)"]);
  });

  it("renders a stage that stopped early with its reason, and ends ERRORED", () => {
    expect(
      render(
        [
          { type: "stage.start", stage: "unit" },
          {
            type: "stage.end",
            stage: "unit",
            status: "errored",
            stopped: { code: "ci.unauthorized", message: "Unauthenticated" },
            skipped: null,
          },
          { type: "job.end", state: "errored", counts: { checks: 0, warnings: 0 } },
        ],
        DEFAULT_MAX_ROWS,
      ),
    ).toEqual([
      "unit",
      "unit  stopped: Unauthenticated (ci.unauthorized)",
      "ERRORED  fix the test or the setup (exit 1)",
    ]);
  });

  it("renders a broken saved query as a failed check listing each error beside its rule", () => {
    expect(
      render(
        [
          jobStart(1),
          { type: "stage.start", stage: "lint" },
          {
            type: "check.result",
            stage: "lint",
            check: { kind: "broken-refs", id: "Cd7kW2pLmX7sYb4nC8dE1", label: 'card "Revenue"' },
            verdict: "failed",
            warnings: [],
            ms: 0,
            detail: {
              entity: { id: 310, type: "card", data: { name: "Revenue", collection_id: null } },
              errors: [
                {
                  rule_id: "missing-column",
                  entity_id: "Cd7kW2pLmX7sYb4nC8dE1",
                  message: 'Column TOTAL is not on transform "transform_0"',
                  detail: "TOTAL",
                  cause: null,
                },
              ],
            },
          },
          { type: "stage.end", stage: "lint", status: "failed", stopped: null, skipped: null },
          { type: "job.end", state: "failed", counts: { checks: 1, warnings: 0 } },
        ],
        DEFAULT_MAX_ROWS,
      ),
    ).toEqual([
      "mb ci run  base 0c9c839  head eff9458  1 entity checked",
      "lint",
      '  ✗ card "Revenue"',
      '      missing-column  Column TOTAL is not on transform "transform_0"',
      "FAILED  fix what the failed checks name (exit 1)",
    ]);
  });

  it("prints an entity's name and a warning's message escaped, so server text cannot forge a line", () => {
    const report: LintReport = {
      status: "failed",
      summary: { errors: 1, warnings: 1, entities: 1 },
      entities: {
        [CARD_ID]: {
          id: 7,
          type: "card",
          data: { name: `Orders${FORGED_LINE}`, collection_id: 3 },
        },
      },
      rules: {
        "missing-column": { severity: "error", description: "A query reads a missing column." },
        "unused-filter": { severity: "warning", description: "A filter matches no column." },
      },
      results: [
        {
          rule_id: "unused-filter",
          entity_id: CARD_ID,
          message: `Filter ${FORGED_LINE}`,
          detail: null,
          cause: null,
        },
        {
          rule_id: "missing-column",
          entity_id: CARD_ID,
          message: "Column TOTAL is missing",
          detail: "TOTAL",
          cause: null,
        },
      ],
    };
    const bodies = brokenRefChecks(report, 0).map(
      ({ check, verdict, warnings, ms, detail }): CiEventBody => ({
        type: "check.result",
        stage: "lint",
        check,
        verdict,
        warnings,
        ms,
        detail,
      }),
    );

    expect(render(bodies, DEFAULT_MAX_ROWS)).toEqual([
      `  ✗ card "Orders${ESCAPED_FORGED_LINE}"`,
      `      ⚠ Filter ${ESCAPED_FORGED_LINE}`,
      "      missing-column  Column TOTAL is missing",
    ]);
  });

  it("prints a test's expectation names, errors, cells and refusal escaped, so server text cannot forge a line", () => {
    const run: DataTestRunResult = {
      status: "failed",
      tables: {},
      expectations: [
        {
          name: `rules${FORGED_LINE}`,
          type: "empty",
          status: "failed",
          columns: [{ name: "note", database_type: "text" }],
          sample: [{ note: FORGED_LINE }],
          truncated: 0,
        },
        {
          name: "unique",
          type: "empty",
          status: "error",
          error: { type: "query-error", message: `boom${FORGED_LINE}` },
        },
      ],
    };
    const refused: CiEventBody = {
      type: "check.result",
      stage: "unit",
      check: { kind: "card-test", id: "2", label: "orders: order rules" },
      verdict: "refused",
      warnings: [],
      ms: 0,
      detail: { error_code: "card-test.missing-inputs", message: `no input${FORGED_LINE}` },
    };

    expect(render([unitCheck("failed", run), refused], DEFAULT_MAX_ROWS)).toEqual([
      "  ✗ orders: order rules  250ms",
      `      ✗ rules${ESCAPED_FORGED_LINE}  1 row, expected none`,
      `          row  note=${ESCAPED_FORGED_LINE}`,
      `      ! unique  error: boom${ESCAPED_FORGED_LINE}`,
      "  ! orders: order rules  refused",
      `      no input${ESCAPED_FORGED_LINE}`,
    ]);
  });

  it("shows --max-rows row lines and counts the rest, including the rows Metabase left out", () => {
    const extra = Array.from({ length: 12 }, (_, index) => ({ id: index, status: "paid" }));

    expect(render([unitCheck("failed", equalsFailure([], extra, 5))], 3)).toEqual([
      "  ✗ orders: order rules  250ms",
      "      ✗ one row per order  12 rows, expected 0",
      ...Array.from({ length: 3 }, (_, index) => `          extra    id=${index}  status=paid`),
      "          +14 more",
    ]);
  });

  it("shows only the counts when --max-rows is 0", () => {
    const extra = [{ id: 1, status: "paid" }];

    expect(render([unitCheck("failed", equalsFailure([], extra, 0))], 0)).toEqual([
      "  ✗ orders: order rules  250ms",
      "      ✗ one row per order  1 row, expected 0",
      "          +1 more",
    ]);
  });

  it("counts the cell mismatches past --max-rows in the +N more line", () => {
    const mismatch = { column: "net_revenue", expected: "0.00", actual: null };
    const result: DataTestRunResult = {
      status: "failed",
      tables: {},
      expectations: [
        {
          name: "revenue per order",
          type: "equals",
          status: "failed",
          columns: [{ name: "net_revenue", database_type: "numeric" }],
          "row-counts": { actual: 3, expected: 3 },
          "missing-rows": [],
          "extra-rows": [],
          "cell-mismatches": [mismatch, mismatch, mismatch],
          truncated: 0,
        },
      ],
    };

    expect(render([unitCheck("failed", result)], 1)).toEqual([
      "  ✗ orders: order rules  250ms",
      "      ✗ revenue per order  3 rows, expected 3",
      "          net_revenue: expected 0.00, got null",
      "          +2 more",
    ]);
  });

  it("renders a cell mismatch as the column with its expected and actual values", () => {
    const result: DataTestRunResult = {
      status: "failed",
      tables: {},
      expectations: [
        {
          name: "revenue per order",
          type: "equals",
          status: "failed",
          columns: [{ name: "net_revenue", database_type: "numeric" }],
          "row-counts": { actual: 1, expected: 1 },
          "missing-rows": [],
          "extra-rows": [],
          "cell-mismatches": [{ column: "net_revenue", expected: "0.00", actual: null }],
          truncated: 0,
        },
      ],
    };

    expect(render([unitCheck("failed", result)], DEFAULT_MAX_ROWS)).toEqual([
      "  ✗ orders: order rules  250ms",
      "      ✗ revenue per order  1 row, expected 1",
      "          net_revenue: expected 0.00, got null",
    ]);
  });

  it("starts no line with a command a column's name spells", () => {
    const result: DataTestRunResult = {
      status: "failed",
      tables: {},
      expectations: [
        {
          name: "revenue per order",
          type: "equals",
          status: "failed",
          columns: [{ name: "::error::forged", database_type: "numeric" }],
          "row-counts": { actual: 1, expected: 1 },
          "missing-rows": [{ "::error::forged": "0.00" }],
          "extra-rows": [],
          "cell-mismatches": [{ column: "::error::forged", expected: "0.00", actual: null }],
          truncated: 0,
        },
      ],
    };

    const lines = render([unitCheck("failed", result)], DEFAULT_MAX_ROWS);

    expect(lines).toContain("          missing  ::error::forged=0.00");
    expect(lines.filter((line) => line.trimStart().startsWith("::"))).toEqual([]);
  });

  it("ends a failed job by asking for a fix to what the failed checks name", () => {
    expect(render([TEST_FAILED, FAILED_JOB_END], DEFAULT_MAX_ROWS).at(-1)).toBe(
      "FAILED  fix what the failed checks name (exit 1)",
    );
  });
});

const TEST_FAILED: CiEventBody = unitCheck(
  "failed",
  equalsFailure([{ id: 1, status: "paid" }], [{ id: 1, status: "refunded" }], 0),
);

const FAILED_JOB_END: CiEventBody = {
  type: "job.end",
  state: "failed",
  counts: { checks: 2, warnings: 0 },
};
