import {
  type DataTestAdhocResult,
  type DataTestAdhocRun,
  type DataTestHealth,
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

function maskedMessage(message: string | null): string | null {
  return message === null ? null : maskUrlUserinfo(message);
}

function maskedError(error: AdhocError): AdhocError {
  return { ...error, message: maskedMessage(error.message) };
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

type Mutant = Extract<DataTestHealth, { status: "measured" }>["results"][number];

function maskedMutant(mutant: Mutant): Mutant {
  if (mutant.verdict !== "invalid") {
    return mutant;
  }
  return { ...mutant, error: { ...mutant.error, message: maskedMessage(mutant.error.message) } };
}

function maskedHealth(health: DataTestHealth): DataTestHealth {
  if (health.status === "not_measured") {
    const reason = { ...health.reason, message: maskUrlUserinfo(health.reason.message) };
    return { ...health, reason };
  }
  return { ...health, results: health.results.map(maskedMutant) };
}

/**
 * `run` as it may be printed: the messages the server sends, a test's error, each expectation's, a
 * planted bug's and the reason a transform's health wasn't measured, can quote a connection URL,
 * and its userinfo and credential query parameters, such as a JDBC URL's `password`, are masked.
 */
export function maskedAdhocRun(run: DataTestAdhocRun): DataTestAdhocRun {
  const masked = { ...run, results: run.results.map(maskedEntry) };
  return run.health === undefined ? masked : { ...masked, health: run.health.map(maskedHealth) };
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

const PERCENT = 100;
const DIFF_INDENT = "      ";

function catchRateText(rate: number | null): string {
  return rate === null ? "no rate" : `${Math.round(rate * PERCENT)}%`;
}

function healthSubjectText({ subject }: DataTestHealth): string {
  const where = subject.from === "archive" ? printable(subject.file) : "the instance's";
  return `transform "${printable(subject.name)}" (${where})`;
}

// One entity's health: how many planted bugs its tests killed, then each one they missed, with the
// diff that planted it; or why none was planted.
function healthLines(health: DataTestHealth): string[] {
  const subject = healthSubjectText(health);
  if (health.status === "not_measured") {
    return [
      `  ${subject}: not measured: ${printable(health.reason.message)} (${printable(health.reason.code)})`,
    ];
  }
  const counted = pluralize(health.killed + health.survived, "mutant", "mutants");
  const capped =
    health.enumerated > health.mutants ? `, ${health.mutants} of ${health.enumerated} planted` : "";
  const headline = `  ${subject}: caught ${health.killed} of ${counted} (${catchRateText(health.catch_rate)}), ${health.invalid} invalid${capped}`;
  const missed = health.results
    .filter((mutant) => mutant.verdict === "survived")
    .flatMap((mutant) => {
      const diff = mutant.diff
        .trimEnd()
        .split("\n")
        .map((line) => `${DIFF_INDENT}${printable(line)}`);
      return [`    missed ${printable(mutant.id)}:`].concat(diff);
    });
  return [headline, ...missed];
}

export function adhocRunSummary(run: DataTestAdhocRun): string {
  const tests = [adhocRunHeadline(run), ...run.results.map(adhocEntryLine)];
  if (run.health === undefined) {
    return tests.join("\n");
  }
  const heading = "Health, planted bugs the tests catch (report only):";
  // An empty report must not read as a clean one: only transforms get an entry.
  const entries =
    run.health.length === 0
      ? [
          "  no transform measured: Metabase measures the transforms the tests ran against, and no other entity",
        ]
      : run.health.flatMap(healthLines);
  return [...tests, heading, ...entries].join("\n");
}
