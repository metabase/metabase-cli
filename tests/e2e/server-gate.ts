import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { isFileNotFoundError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";
import type { FeatureName } from "@metabase/client/version/features";
import { createServerProfile, type ServerProfile } from "@metabase/client/version/profile";
import type { RequirementFailure } from "@metabase/client/version/capability-error";
import { checkFeatures, worktreeFailure } from "@metabase/client/version/requirement-check";
import { describeVersion, type ReleaseVersion } from "@metabase/client/version/tag";

import { readBootstrapSync } from "./bootstrap-data";
import { resolveStackId } from "./defaults";

const HERE = dirname(fileURLToPath(import.meta.url));

// Gates run at module top level in the test worker, where `isolate: true` resets the module
// registry per file — a module-level array could not accumulate across suites. The stack id scopes
// the file so `e2e:matrix --parallel` stacks in one checkout do not overwrite each other's log.
export const GATE_SKIP_FILE_PATH = resolve(HERE, `.gate-skips.${resolveStackId()}.json`);

const GateSkip = z.object({
  lane: z.string(),
  reason: z.string(),
});
export type GateSkip = z.infer<typeof GateSkip>;

const GateSkipLog = z.array(GateSkip);

export function readGateSkips(): GateSkip[] {
  let raw: string;
  try {
    raw = readFileSync(GATE_SKIP_FILE_PATH, "utf8");
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return [];
    }
    throw error;
  }
  return parseJson(raw, GateSkipLog, { source: GATE_SKIP_FILE_PATH });
}

export function clearGateSkips(): void {
  try {
    unlinkSync(GATE_SKIP_FILE_PATH);
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return;
    }
    throw error;
  }
}

function recordGateSkip(lane: string, reason: string): void {
  const logged = readGateSkips();
  if (logged.some((entry) => entry.lane === lane)) {
    return;
  }
  writeFileSync(GATE_SKIP_FILE_PATH, `${JSON.stringify([...logged, { lane, reason }], null, 2)}\n`);
}

// The same profile the CLI builds from a cached probe, so a gate and the command it guards agree:
// a development build is ahead of every release and every version-gated suite runs there, while a
// token feature the server lacks still skips.
function resolveServerProfile(): ServerProfile {
  return createServerProfile(readBootstrapSync().server);
}

// `lane` names the describe or test the caller guards with the returned reason. It is what the
// closing report prints, so an unmet gate says which coverage went dark rather than adding one
// more anonymous digit to vitest's skip count.
export const DOWNGRADE_REMEDY = "Or install an `@metabase/cli` release that targets this server.";

export function requireServer(lane: string, required: readonly FeatureName[]): string | null {
  const failure = requirementFailure(required);
  if (failure === null) {
    return null;
  }
  recordGateSkip(lane, failure.detail);
  return failure.detail;
}

// Gate for a lane that needs what the bootstrap seeds only where the server lets it, such as a
// data app, which only an import creates.
export function requireSeeded(lane: string, seeded: boolean, reason: string): string | null {
  if (seeded) {
    return null;
  }
  recordGateSkip(lane, reason);
  return reason;
}

// The inverse gate, for a lane pinning how a server without `features` answers: a stack holding
// every one of them cannot show that, so the lane skips there and is reported like any other.
export function requireServerWithout(
  lane: string,
  features: readonly FeatureName[],
): string | null {
  if (requirementFailure(features) !== null) {
    return null;
  }
  const reason = `this server has ${features.join(", ")}, so it cannot show how one without them answers`;
  recordGateSkip(lane, reason);
  return reason;
}

export function runsRelease(): boolean {
  return readBootstrapSync().server.version.kind === "release";
}

const DEVELOPMENT_BUILD_REASON = "this server is a development build, which names no release";

// Gate for a lane pinning what the CLI derives from the server's release number, which only a
// release has.
export function requireRelease(lane: string): string | null {
  if (runsRelease()) {
    return null;
  }
  recordGateSkip(lane, DEVELOPMENT_BUILD_REASON);
  return DEVELOPMENT_BUILD_REASON;
}

// The release this stack runs, for a lane `requireRelease` let through.
export function stackRelease(): ReleaseVersion {
  const { version } = readBootstrapSync().server;
  if (version.kind !== "release") {
    throw new Error(
      `this stack runs ${describeVersion(version)}, not a release: gate the lane with requireRelease`,
    );
  }
  return version;
}

const OAUTH_UNSUPPORTED_REASON =
  "server does not support full-API OAuth login (Metabase v62.3.3+) — re-run e2e:bootstrap if the image changed";

// Gate for the OAuth login suite: a version check would be wrong here (head images without the
// OAuth backend would run and fail), so bootstrap probes the discovery endpoint live and the
// suite keys off that. The probe also rejects the agent-API-only OAuth server v60, v61 and the
// first v62 patches ship. Re-run `bun run e2e:bootstrap` after switching images.
export function requireOAuthServer(lane: string): string | null {
  if (readBootstrapSync().server.oauthSupported) {
    return null;
  }
  recordGateSkip(lane, OAUTH_UNSUPPORTED_REASON);
  return OAUTH_UNSUPPORTED_REASON;
}

// The first of `required` this stack lacks, as the client explains the server's refusal of it, so a
// suite pinning a live refusal can pick the generation's exact message by its reason.
export function requirementFailure(required: readonly FeatureName[]): RequirementFailure | null {
  return checkFeatures(required, resolveServerProfile());
}

// How the client refuses a request naming a remote-sync worktree on this stack, or `null` when the
// stack has worktrees.
export function worktreeRefusal(): RequirementFailure | null {
  return worktreeFailure(resolveServerProfile());
}

// The exact question the client asks of a fresh probe to explain a refusal or to check a parameter. It logs nothing: a
// suite reading it asserts one of two exact outcomes rather than skipping coverage.
export function serverHas(feature: FeatureName): boolean {
  return resolveServerProfile().features[feature];
}

// How the server, not the client-side validator, refuses a definition whose `stages` is empty. A
// server answering with a 400 names the empty list in Malli's words; the sentence it adds about the
// whole definition differs by command and generation and quotes the query, so a suite checks the
// message contains this part. An older server answers with a 500 whose stack trace carries the
// schema check's own message, so a 400 there fails either way.
export function emptyStagesRejection(): string {
  return serverHas("invalidMbqlIsBadRequest")
    ? "definition.stages: should have at least 1 elements, received: []"
    : "Value does not match schema";
}

// A query the server cannot normalize — a database id that is not an integer, say — is refused with
// one message for the whole query, before any field-level schema check names the field.
export const QUERY_NORMALIZATION_MESSAGE =
  "Invalid query: missing or invalid Database ID (:database)";
