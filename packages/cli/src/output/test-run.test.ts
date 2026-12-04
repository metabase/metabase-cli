import { describe, expect, it } from "vitest";

import type {
  DataTestExpectationResult,
  DataTestRunDetail,
  DataTestRunResult,
} from "@metabase/client/domain/data-test";

import { storedResultSummary, testRunSummary } from "./test-run";

const PASSED: DataTestExpectationResult = {
  name: "no negatives",
  type: "empty",
  status: "passed",
};
const FAILED: DataTestExpectationResult = {
  name: "totals add up",
  type: "empty",
  status: "failed",
  columns: [],
  sample: [],
  truncated: 0,
};
const ERRORED: DataTestExpectationResult = {
  name: "unique ids",
  type: "empty",
  status: "error",
  error: { type: "expectation-failed", message: "boom" },
};

function run(
  status: DataTestRunResult["status"],
  expectations: DataTestRunResult["expectations"],
): DataTestRunResult {
  return { status, expectations, tables: {} };
}

describe("testRunSummary", () => {
  it("counts the expectations of a run that passed", () => {
    expect(testRunSummary("card-test:34", run("passed", [PASSED, PASSED]))).toBe(
      "card-test:34 passed 2 expectations.",
    );
  });

  it("names the expectations that failed and the ones that could not run", () => {
    expect(testRunSummary("card-test:34", run("failed", [PASSED, FAILED, ERRORED]))).toBe(
      "card-test:34 failed — failed: totals add up; could not run: unique ids.",
    );
  });

  it("prints expectation names escaped, so a name cannot forge a line", () => {
    const forged = { ...FAILED, name: "totals\nPASSED" };

    expect(testRunSummary("card-test:34", run("failed", [forged]))).toBe(
      "card-test:34 failed — failed: totals\\u000aPASSED.",
    );
  });

  it("gives the bare status of a run that did not pass with no expectation to name", () => {
    expect(testRunSummary("card-test:34", run("error", []))).toBe("card-test:34 error.");
  });
});

function stored(fields: Pick<DataTestRunDetail, "result" | "can_read_result">): DataTestRunDetail {
  return {
    id: 31,
    test_type: "card",
    test_id: 34,
    status: "failed",
    start_time: "2026-01-01T00:00:00Z",
    end_time: "2026-01-01T00:00:01Z",
    initiated_by: 1,
    last_heartbeat: "2026-01-01T00:00:00Z",
    ...fields,
  };
}

describe("storedResultSummary", () => {
  it("names the expectations a stored result failed, leaving the test and status to their own lines", () => {
    const result = run("failed", [PASSED, FAILED]);

    expect(storedResultSummary(stored({ result, can_read_result: true }))).toBe(
      "failed: totals add up.",
    );
  });

  it("counts the expectations of a stored result that passed", () => {
    const result = run("passed", [PASSED, PASSED]);

    expect(storedResultSummary(stored({ result, can_read_result: true }))).toBe(
      "2 expectations passed.",
    );
  });

  it("gives the message and error code of a run that was refused", () => {
    const result = {
      message: "The query under test failed to run.",
      "error-code": "card-test.query-failed",
    };

    expect(storedResultSummary(stored({ result, can_read_result: true }))).toBe(
      "The query under test failed to run. (card-test.query-failed)",
    );
  });

  it("says a result with an expectation type newer than this CLI cannot be read", () => {
    const result = {
      status: "failed",
      expectations: [{ name: "ids are unique", type: "unique", status: "failed" }],
      tables: {},
    };

    expect(storedResultSummary(stored({ result, can_read_result: true }))).toBe(
      "stored in a form this CLI version does not read; print it with --json",
    );
  });

  it("says a readable run stored no result", () => {
    expect(storedResultSummary(stored({ result: null, can_read_result: true }))).toBe(
      "none stored",
    );
  });

  it.each([true, false])(
    "says a run that has not ended has no result yet, whether the caller may read it: %s",
    (canReadResult) => {
      const started = {
        ...stored({ result: null, can_read_result: canReadResult }),
        status: "started" as const,
      };

      expect(storedResultSummary(started)).toBe("none yet; the run has not ended");
    },
  );

  it("says a caller who may not read the result cannot read it, not that one exists", () => {
    expect(storedResultSummary(stored({ result: null, can_read_result: false }))).toBe(
      "not readable by the caller",
    );
  });

  it("says a timed-out run stored no result, whether the caller may read it", () => {
    const timedOut = {
      ...stored({ result: null, can_read_result: false }),
      status: "timeout" as const,
    };

    expect(storedResultSummary(timedOut)).toBe("none stored");
  });
});
