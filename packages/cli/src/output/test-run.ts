import {
  type DataTestExpectationResult,
  type DataTestRunDetail,
  DataTestRunRefusal,
  DataTestRunResult,
} from "@metabase/client/domain/data-test";

import { testRefText } from "../core/data-test";
import { pluralize } from "./pluralize";
import { printable } from "./table";

type ExpectationStatus = DataTestExpectationResult["status"];

function namesOf(expectations: DataTestExpectationResult[], status: ExpectationStatus): string[] {
  return expectations
    .filter((expectation) => expectation.status === status)
    .map((e) => printable(e.name));
}

function unmetExpectations(result: DataTestRunResult): string | null {
  const failed = namesOf(result.expectations, "failed");
  const errored = namesOf(result.expectations, "error");
  const parts = [
    failed.length > 0 ? `failed: ${failed.join(", ")}` : null,
    errored.length > 0 ? `could not run: ${errored.join(", ")}` : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join("; ");
}

export function testRunSummary(label: string, result: DataTestRunResult): string {
  if (result.status === "passed") {
    const count = pluralize(result.expectations.length, "expectation", "expectations");
    return `${label} passed ${count}.`;
  }
  const unmet = unmetExpectations(result);
  if (unmet === null) {
    return `${label} ${result.status}.`;
  }
  return `${label} ${result.status} — ${unmet}.`;
}

export function runTestText(run: DataTestRunDetail): string {
  return testRefText({ type: run.test_type, id: run.test_id });
}

const UNREAD_RESULT_SUMMARY =
  "stored in a form this CLI version does not read; print it with --json";

function nullResultSummary(run: DataTestRunDetail): string {
  if (run.status === "started") {
    return "none yet; the run has not ended";
  }
  // The server nulls the result for a caller it does not let read it, whether or not one was
  // stored, so that caller cannot know whether a result exists. A timed-out run never stores one.
  if (run.can_read_result || run.status === "timeout") {
    return "none stored";
  }
  return "not readable by the caller";
}

function readResultSummary(result: DataTestRunResult): string {
  if (result.status === "passed") {
    return `${pluralize(result.expectations.length, "expectation", "expectations")} passed.`;
  }
  return `${unmetExpectations(result) ?? result.status}.`;
}

export function storedResultSummary(run: DataTestRunDetail): string {
  const { result } = run;
  if (result === null) {
    return nullResultSummary(run);
  }
  const refusal = DataTestRunRefusal.safeParse(result);
  if (refusal.success) {
    return `${refusal.data.message} (${refusal.data["error-code"]})`;
  }
  const read = DataTestRunResult.safeParse(result);
  return read.success ? readResultSummary(read.data) : UNREAD_RESULT_SUMMARY;
}
