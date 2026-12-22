import {
  type DataTestAdhocResult,
  type DataTestAdhocRun,
  isAdhocFileResult,
  type DataTestExpectationResult,
  type DataTestRunDetail,
  DataTestRunRefusal,
  DataTestRunResult,
} from "@metabase/client/domain/data-test";

import { testRefText } from "../core/data-test";
import { maskUrlUserinfo } from "../core/userinfo";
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

// A test is named by its file, where a reader finds it. A test that ran against the instance's
// entity, because the files sent don't hold it, says so.
function adhocTestLabel(entry: DataTestAdhocResult): string {
  const where = entry.subject.from === "instance" ? ", against the instance's entity" : "";
  return `${printable(entry.test_type)} test "${printable(entry.name)}" (${printable(entry.file)}${where})`;
}

type AdhocEntry = DataTestAdhocRun["results"][number];

function messageText(message: string | null): string {
  return message === null ? "no message" : printable(message);
}

// Every entry but a test that ran carries an error.
type AdhocError = Extract<AdhocEntry, { status: "missing" }>["error"];

function maskedError(error: AdhocError): AdhocError {
  return error.message === null ? error : { ...error, message: maskUrlUserinfo(error.message) };
}

function maskedExpectation(expectation: DataTestExpectationResult): DataTestExpectationResult {
  if (expectation.status !== "error") {
    return expectation;
  }
  const message = maskUrlUserinfo(expectation.error.message);
  return { ...expectation, error: { ...expectation.error, message } };
}

function maskedEntry(entry: AdhocEntry): AdhocEntry {
  if (!isAdhocFileResult(entry)) {
    return { ...entry, error: maskedError(entry.error) };
  }
  switch (entry.status) {
    case "passed":
    case "failed": {
      const expectations = entry.result.expectations.map(maskedExpectation);
      return { ...entry, result: { ...entry.result, expectations } };
    }
    case "refused":
    case "error":
    case "missing": {
      return { ...entry, error: maskedError(entry.error) };
    }
  }
}

/**
 * `run` as it may be printed: the error messages the server sends, a test's and each expectation's,
 * can quote a connection URL, and its userinfo and credential query parameters, such as a JDBC URL's
 * `password`, are masked.
 */
export function maskedAdhocRun(run: DataTestAdhocRun): DataTestAdhocRun {
  return { ...run, results: run.results.map(maskedEntry) };
}

function adhocEntryLine(entry: AdhocEntry): string {
  if (isAdhocFileResult(entry)) {
    return adhocTestLine(entry);
  }
  return `  test ${printable(entry.entity_id)} ${entry.status}: ${messageText(entry.error.message)}`;
}

function adhocTestLine(entry: DataTestAdhocResult): string {
  const label = adhocTestLabel(entry);
  switch (entry.status) {
    case "passed":
    case "failed": {
      return `  ${testRunSummary(label, entry.result)}`;
    }
    case "refused":
    case "error":
    case "missing": {
      return `  ${label} ${entry.status}: ${messageText(entry.error.message)}`;
    }
  }
}

export function adhocRunHeadline(run: DataTestAdhocRun): string {
  const tests = pluralize(run.results.length, "test", "tests");
  if (run.results.length === 0) {
    return "No test ran: the entity files sent hold no test.";
  }
  if (run.status === "passed") {
    return `${tests} in the entity files sent passed.`;
  }
  const notPassed = run.results.filter((entry) => entry.status !== "passed").length;
  return `${notPassed} of ${tests} in the entity files sent did not pass.`;
}

export function adhocRunSummary(run: DataTestAdhocRun): string {
  return [adhocRunHeadline(run), ...run.results.map(adhocEntryLine)].join("\n");
}
