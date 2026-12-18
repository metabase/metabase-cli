import { AbortError, toMetabaseError } from "@metabase/client/errors";
import type { ErrorCategory, MetabaseError } from "@metabase/client/errors";
import { CapabilityError } from "@metabase/client/version/capability-error";
import { FEATURE_RULES, type FeatureName, ruleGap } from "@metabase/client/version/features";
import { parseTag } from "@metabase/client/version/tag";

import { errorCodeFor } from "../core/error-code";
import { ProfileRefreshedError } from "../core/profile-refreshed-error";
import { consumeLegacyEnvWarnings, ENV_VERBOSE, readEnv } from "../core/env";
import { maskUrlUserinfo } from "../core/userinfo";
import {
  CodedConfigError,
  type ErrorCode,
  UnremediedCapabilityError,
} from "../runtime/coded-config-error";
import { PREFLIGHT_SKIP_REMEDY, warn } from "./notice";
import { isPromptCancel } from "./prompt";
import { terminalJson } from "./render";
import { printableLines } from "./table";
import type { Format } from "./types";

const VERBOSE_BREADCRUMB = "(rerun with MB_VERBOSE=1 for details)";

// The client states the version floor; naming a release that clears it is the CLI's own business.
const DOWNGRADE_REMEDY = "Or install an `@metabase/cli` release that targets this server.";

// A server without the run history still runs a test and answers with its result, if its license
// grants data testing, which a refusal for the history's version does not say.
export const RUN_HISTORY_REMEDY =
  "To read a test's result without the run history, run it again, which needs the `transforms-testing` license: `mb test run --id <type>-test:<id>`.";

// A server too old for the run history runs a test only if its version holds this, which every
// test type needs.
const TEST_RUN_FEATURE: FeatureName = "transformTests";

// A server without curated search may still filter to verified items, which is narrower: curated
// search also takes official collections and the Library. The license is named because a refusal
// for curated search's version cannot see it.
export const VERIFIED_SEARCH_REMEDY =
  "To find only verified items instead, use --verified, which needs the `content_verification` license.";

const FAILURE_EXIT_CODE = 1;
const USAGE_EXIT_CODE = 2;
const INTERRUPTED_EXIT_CODE = 130;

// A process exit code is the CLI's policy, so the client's taxonomy carries none. The switch is total
// over the discriminant and has no `default`: a category added to the taxonomy stops compiling
// here until someone decides what it should exit with.
export function exitCodeFor(category: ErrorCategory): number {
  switch (category) {
    case "config":
    case "capability": {
      return USAGE_EXIT_CODE;
    }
    case "abort": {
      return INTERRUPTED_EXIT_CODE;
    }
    case "network":
    case "http":
    case "validation":
    case "response-shape":
    case "partial-write":
    case "timeout":
    case "internal":
    case "failed":
    case "unknown": {
      return FAILURE_EXIT_CODE;
    }
  }
}

interface JsonErrorPayload {
  category: ErrorCategory;
  code: ErrorCode;
  message: string;
  remedies: readonly string[];
  exitCode: number;
  detail?: unknown;
}

interface ErrorOutcome {
  code: ErrorCode;
  remedies: readonly string[];
  exitCode: number;
}

interface JsonErrorEnvelope {
  ok: false;
  error: JsonErrorPayload;
}

export function reportError(error: unknown, format?: Format): void {
  const handled = isPromptCancel(error) ? new AbortError() : toMetabaseError(error);
  const verbose = readEnv(ENV_VERBOSE) === "1";
  const exitCode = exitCodeFor(handled.category);
  const code = errorCodeFor(handled);
  const remedies = remediesFor(handled, code);
  if (format === "json") {
    writeJsonError(handled, { code, remedies, exitCode }, verbose);
  } else {
    writeTextError(handled, remedies, verbose);
  }
  for (const message of consumeLegacyEnvWarnings()) {
    warn(message);
  }
  process.exitCode = exitCode;
}

// A license without data testing runs no test either, so only a build without the history's route,
// or a server too old for the history but not for test runs, is pointed at a run. A refusal for the
// history's version carries no license, so the remedy names the license a run needs.
function lacksRunHistory(handled: MetabaseError): boolean {
  if (!(handled instanceof CapabilityError) || handled.developerDetail.feature !== "dataTestRuns") {
    return false;
  }
  const { reason, serverVersion } = handled.developerDetail;
  if (reason === "route-missing") {
    return true;
  }
  return reason === "version-too-old" && versionHolds(TEST_RUN_FEATURE, serverVersion);
}

// Only a server whose version holds content verification is pointed at `--verified`.
function lacksCuratedSearch(handled: MetabaseError): boolean {
  if (
    !(handled instanceof CapabilityError) ||
    handled.developerDetail.feature !== "curatedSearch"
  ) {
    return false;
  }
  const { reason, serverVersion } = handled.developerDetail;
  return (
    (reason === "version-too-old" || reason === "route-missing") &&
    versionHolds("contentVerification", serverVersion)
  );
}

// A development build is past every floor.
function versionHolds(feature: FeatureName, serverVersion: string): boolean {
  const version = parseTag(serverVersion);
  const major = version.kind === "release" ? version.major : "development";
  return ruleGap(FEATURE_RULES[feature], major, null)?.kind !== "version";
}

// A refusal the client made before the wire carries no server answer as its cause. One the server
// answered does, and no flag gets a call past the server's own refusal. A superseded value is refused
// on a server that holds the feature, so skipping the check sends the old value for the server to
// remap without a word.
function isRefusedBeforeSending(handled: MetabaseError): boolean {
  return (
    handled instanceof CapabilityError &&
    handled.cause === undefined &&
    handled.developerDetail.reason !== "superseded-by-feature"
  );
}

// What the CLI adds to a message the client had to phrase without knowing who would print it. Both
// output formats carry them, so an agent reading `--json` gets the same remediation a human does.
function remediesFor(handled: MetabaseError, code: ErrorCode): readonly string[] {
  // The refresh note says whether to retry; a remedy naming another release would contradict it.
  if (handled instanceof ProfileRefreshedError) {
    return [handled.note];
  }
  // A coded config error is a command's own account of the failure it hit, such as a login whose
  // probe failed, so a remedy for that failure met mid-command would point the wrong way.
  if (handled instanceof CodedConfigError || handled instanceof UnremediedCapabilityError) {
    return [];
  }
  const downgrade = code === "server.version-too-old" ? [DOWNGRADE_REMEDY] : [];
  const runHistory = lacksRunHistory(handled) ? [RUN_HISTORY_REMEDY] : [];
  const verified = lacksCuratedSearch(handled) ? [VERIFIED_SEARCH_REMEDY] : [];
  const skip = isRefusedBeforeSending(handled) ? [PREFLIGHT_SKIP_REMEDY] : [];
  return [...downgrade, ...runHistory, ...verified, ...skip];
}

function writeTextError(
  handled: MetabaseError,
  remedies: readonly string[],
  verbose: boolean,
): void {
  const message = maskUrlUserinfo(handled.userMessage);
  process.stderr.write(printableLines(message) + "\n");
  for (const remedy of remedies) {
    process.stderr.write(printableLines(maskUrlUserinfo(remedy)) + "\n");
  }
  if (handled.developerDetail === null) {
    return;
  }
  if (verbose) {
    const detail = terminalJson(handled.developerDetail, stderrPretty());
    process.stderr.write(maskUrlUserinfo(detail) + "\n");
  } else {
    process.stderr.write(VERBOSE_BREADCRUMB + "\n");
  }
}

function stderrPretty(): boolean {
  return process.stderr.isTTY === true;
}

function writeJsonError(handled: MetabaseError, outcome: ErrorOutcome, verbose: boolean): void {
  const { code, remedies, exitCode } = outcome;
  const payload: JsonErrorPayload = {
    category: handled.category,
    code,
    message: maskUrlUserinfo([handled.userMessage, ...remedies].join("\n")),
    remedies,
    exitCode,
  };
  if (verbose && handled.developerDetail !== null) {
    payload.detail = handled.developerDetail;
  }
  const envelope: JsonErrorEnvelope = { ok: false, error: payload };
  process.stderr.write(maskUrlUserinfo(terminalJson(envelope, stderrPretty())) + "\n");
}
