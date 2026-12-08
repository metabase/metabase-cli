import { z } from "zod";

import { MetabaseError } from "../errors";
import { BAD_REQUEST_STATUS, type HttpError } from "../http/errors";

import { FEATURE_NAMES } from "./features";

export const RequirementReason = z.enum([
  "version-too-old",
  "version-too-new",
  "missing-token-feature",
  "superseded-by-feature",
  "route-missing",
]);
export type RequirementReason = z.infer<typeof RequirementReason>;

// The feature a client method needed and the profile lacked, with the rule that decided it, so a
// consumer can explain the refusal without re-reading the feature table. `version-too-new` is a
// server past the last major the feature holds on, which no upgrade answers.
// `superseded-by-feature` is the converse of a lack: the profile has the feature, which takes the
// value the call carried out of the server's vocabulary. `route-missing` is a server whose version
// holds the feature but which has no route for it, as a build cut before its major's release. A
// schema rather than a bare type because a consumer that reports the refusal in its own output
// wants to describe it.
export const RequirementFailure = z.object({
  reason: RequirementReason,
  detail: z.string(),
  feature: z.enum(FEATURE_NAMES),
  since: z.number().int(),
  tokenFeature: z.string().nullable(),
  serverVersion: z.string(),
});
export type RequirementFailure = z.infer<typeof RequirementFailure>;

export function versionTooOldMessage(since: number, serverVersion: string): string {
  return `This operation requires Metabase v${since}+ (this server is ${serverVersion}). Upgrade Metabase to use it.`;
}

export function versionTooNewMessage(until: number, serverVersion: string): string {
  return `This operation is supported up to Metabase v${until} (this server is ${serverVersion}). This server is too new for it.`;
}

export function routeMissingMessage(feature: string, serverVersion: string): string {
  return `This operation needs '${feature}', which this server (${serverVersion}) should serve by its version, but it has no route for the request. A pre-release build can lack what its release serves; if this is one, a later build may serve it.`;
}

export function missingTokenFeatureMessage(tokenFeature: string): string {
  return `This operation requires the '${tokenFeature}' premium feature (not enabled on this server).`;
}

// An explained refusal carries the server's answer as its `cause`. A 400 may have rejected the call
// for a reason other than the missing feature, so its message also quotes what the server said,
// when it said anything; a 402 or an unrouted 404 says nothing the requirement does not. The field
// errors stay structured on the cause rather than being re-rendered here.
export class CapabilityError extends MetabaseError {
  readonly category = "capability";
  readonly isRetryable = false;
  readonly developerDetail: RequirementFailure;

  constructor(failure: RequirementFailure, refusal: HttpError | null = null) {
    super(capabilityMessage(failure, refusal), refusal === null ? undefined : { cause: refusal });
    this.name = "CapabilityError";
    this.developerDetail = failure;
  }
}

function capabilityMessage(failure: RequirementFailure, refusal: HttpError | null): string {
  if (refusal === null || refusal.status !== BAD_REQUEST_STATUS) {
    return failure.detail;
  }
  const said = refusal.serverMessage;
  if (said === null) {
    return failure.detail;
  }
  return `${failure.detail}\nMetabase answered ${refusal.status}: ${said}`;
}
