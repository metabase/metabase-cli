import { z } from "zod";

import { ConfigError } from "@metabase/client/errors";
import { atPastHostRefusal, displayUrl, requestBase } from "@metabase/client/url";
import type { ServerInfo } from "@metabase/client/version/probe";

import {
  listProfileRecords,
  resolveRecordCredential,
  writeProbeFailure,
  writeProbeResult,
} from "../../core/auth/storage";
import { ServerSummary, summarizeServer } from "../../core/auth/server-summary";
import { verifyAndProbe, type VerifyFailure } from "../../core/auth/verify";
import { createCredentialRefresher } from "../../core/config";
import {
  ProbedUser,
  profileAuthMethod,
  ProfileAuthMethod,
  ProfileLastFailure,
  type ProfileLastProbe,
  type ProfileRecord,
} from "../../core/auth/profile-record";
import { warn } from "../../output/notice";
import { renderList } from "../../output/render";
import { type ListEnvelope, listEnvelopeSchema } from "../../output/types";
import type { ResourceView } from "../../output/view";
import { windowList } from "../../output/window";
import { interruptSignal } from "../../runtime/interrupt";
import { listFlags, outputFlags } from "../flags";
import {
  renderAuthMethod,
  renderSkew,
  renderTimestamp,
  renderUserRole,
  renderVersionTag,
} from "./render";
import { defineMetabaseCommand } from "../runtime";

const AuthProfileStatus = z.enum([
  "ok",
  "auth-failed",
  "network-error",
  "server-error",
  "not-probed",
  "invalid-url",
]);
type AuthProfileStatusValue = z.infer<typeof AuthProfileStatus>;

const AuthProfile = z.object({
  profile: z.string(),
  // null when the stored URL isn't a valid URL, which may hold part of a password: `invalid-url`.
  url: z.string().nullable(),
  method: ProfileAuthMethod,
  authenticated: z.boolean(),
  status: AuthProfileStatus,
  user: ProbedUser.nullable(),
  ...ServerSummary.shape,
  lastProbedAt: z.iso.datetime().nullable(),
  lastFailure: ProfileLastFailure.nullable(),
});
type AuthProfileJson = z.infer<typeof AuthProfile>;

export const AuthProfileListEnvelope = listEnvelopeSchema(AuthProfile);

const STATUS_LABEL: Readonly<Record<AuthProfileStatusValue, string>> = Object.freeze({
  ok: "OK",
  "auth-failed": "Auth failed",
  "network-error": "Network error",
  "server-error": "Server error",
  "not-probed": "Not probed",
  "invalid-url": "Invalid URL",
});

const authProfileView: ResourceView<AuthProfileJson> = {
  compactPick: AuthProfile,
  tableColumns: [
    { key: "profile", label: "Profile" },
    { key: "url", label: "URL" },
    { key: "method", label: "Auth", format: (value) => renderAuthMethod(value) },
    { key: "status", label: "Status", format: (value) => renderStatus(value) },
    { key: "user", label: "Role", format: (value) => renderUserRole(value) },
    { key: "version", label: "Version", format: (value) => renderVersionTag(value) },
    { key: "skew", label: "Skew", format: (value) => renderSkew(value) },
    { key: "lastProbedAt", label: "Last probed", format: (value) => renderTimestamp(value) },
  ],
};

function renderStatus(value: unknown): string {
  const parsed = AuthProfileStatus.safeParse(value);
  return parsed.success ? STATUS_LABEL[parsed.data] : "—";
}

export default defineMetabaseCommand({
  meta: { name: "list", description: "List configured authentication profiles" },
  details: `A profile whose stored URL isn't a valid URL, such as one with an \`@\` past its host, as when a password holds an unencoded \`/\`, \`?\` or \`#\`, isn't probed: its row has \`status\` \`invalid-url\`, \`url\` and \`lastFailure\` null, and stderr names it, quoting none of the URL. Log in to it again with the password percent-encoded.`,
  docs: "Probes every listed profile with a valid URL again, one at a time, which can refresh and save an expired OAuth token. `--limit` and `--offset` pick the profiles before any probe. `status` is `ok`, `auth-failed`, `network-error`, `server-error`, `not-probed` (no stored credential) or `invalid-url`; for each `auth-failed` row, a warning gives the `mb auth login --profile <name>` command that renews it.",
  requires: ["user.current"],
  args: { ...outputFlags, ...listFlags },
  outputSchema: AuthProfileListEnvelope,
  examples: ["mb auth list", "mb auth list --json"],
  async run({ ctx }) {
    // Window the stored records before probing: each probe is a round trip, so `--limit 1` over
    // ten profiles should cost one, and the warnings below should name only rows the user saw.
    const window = windowList(await listProfileRecords(), ctx.range);
    // Verify and persist one profile at a time: a verify can refresh+rewrite an expired OAuth
    // token, so serializing avoids two profiles racing on the shared profiles.json.
    const items: AuthProfileJson[] = [];
    for (const record of window.data) {
      items.push(await persistAndProject(await verifyOne(record)));
    }
    const envelope: ListEnvelope<AuthProfileJson> = { ...window, data: items };
    renderList(envelope, authProfileView, ctx);

    for (const item of items) {
      if (item.status === "invalid-url") {
        warn(
          `${item.profile}: its URL isn't a valid URL, so it isn't shown or probed. A password with an unencoded \`/\`, \`?\` or \`#\` makes one: run \`mb auth login --profile ${item.profile}\` with the password percent-encoded.`,
        );
      }
      if (item.status === "auth-failed" && item.lastFailure !== null) {
        warn(
          `${item.profile}: ${item.lastFailure.reason}. Run \`mb auth login --profile ${item.profile}\` to update the token.`,
        );
      }
    }
  },
});

interface VerificationEntry {
  record: ProfileRecord;
  url: string;
  verification: VerificationOutcome;
}

interface NoCredsOutcome {
  kind: "no-creds";
}

// A URL that isn't valid, or that the parser would read with the user as its host: probing it would
// send the credential there.
interface InvalidUrlOutcome {
  kind: "invalid-url";
}

interface SuccessOutcome {
  kind: "success";
  user: ProbedUser;
  server: ServerInfo;
}

interface FailureOutcome {
  kind: "failure";
  failure: VerifyFailure;
}

type VerificationOutcome = NoCredsOutcome | InvalidUrlOutcome | SuccessOutcome | FailureOutcome;

function isValidUrl(url: string): boolean {
  if (atPastHostRefusal(url) !== null) {
    return false;
  }
  try {
    requestBase(url);
    return true;
  } catch (error) {
    if (error instanceof ConfigError) {
      return false;
    }
    throw error;
  }
}

async function verifyOne(record: ProfileRecord): Promise<VerificationEntry> {
  if (!isValidUrl(record.url)) {
    return { record, url: record.url, verification: { kind: "invalid-url" } };
  }
  // Resolve from the record already in hand (listProfileRecords loaded it) rather than re-reading
  // and re-parsing the whole profiles.json once per profile.
  const resolved = resolveRecordCredential(record);
  if (resolved === null) {
    return { record, url: record.url, verification: { kind: "no-creds" } };
  }
  // Pass a refresher so an expired-but-refreshable OAuth profile self-heals on the 401 probe
  // instead of being reported as auth-failed.
  const result = await verifyAndProbe(resolved.url, resolved.credential, {
    refresh: createCredentialRefresher(record.name),
    signal: interruptSignal,
  });
  if (result.ok) {
    return {
      record,
      url: resolved.url,
      verification: { kind: "success", user: result.user, server: result.server },
    };
  }
  return { record, url: resolved.url, verification: { kind: "failure", failure: result } };
}

async function persistAndProject(entry: VerificationEntry): Promise<AuthProfileJson> {
  const { record, url, verification } = entry;
  if (verification.kind === "no-creds") {
    return toJson(record, "not-probed");
  }
  if (verification.kind === "invalid-url") {
    return toJson(record, "invalid-url");
  }
  if (verification.kind === "success") {
    const probe = await writeProbeResult(record.name, {
      user: verification.user,
      server: verification.server,
    });
    if (probe === null) {
      return toJson(record, "not-probed");
    }
    return projectSuccess(record, url, probe);
  }
  const failure = await writeProbeFailure(record.name, {
    kind: verification.failure.kind,
    reason: verification.failure.message,
  });
  if (failure === null) {
    return toJson(record, "not-probed");
  }
  return toJson({ ...record, lastFailure: failure }, statusFromVerification(verification.failure));
}

function projectSuccess(
  record: ProfileRecord,
  url: string,
  probe: ProfileLastProbe,
): AuthProfileJson {
  return {
    profile: record.name,
    url: displayUrl(url),
    method: profileAuthMethod(record),
    authenticated: true,
    status: "ok",
    user: probe.user,
    ...summarizeServer(probe),
    lastProbedAt: probe.at,
    lastFailure: null,
  };
}

function toJson(record: ProfileRecord, status: AuthProfileStatusValue): AuthProfileJson {
  const probe = record.lastProbe;
  const invalid = status === "invalid-url";
  return {
    profile: record.name,
    url: invalid ? null : displayUrl(record.url),
    method: profileAuthMethod(record),
    authenticated: status === "ok",
    status,
    user: probe?.user ?? null,
    ...summarizeServer(probe),
    lastProbedAt: probe?.at ?? null,
    // A failure stored before the URL was refused can quote the host it read, a password's start.
    lastFailure: invalid ? null : record.lastFailure,
  };
}

function statusFromVerification(failure: VerifyFailure): AuthProfileStatusValue {
  if (failure.kind === "auth") {
    return "auth-failed";
  }
  if (failure.kind === "network") {
    return "network-error";
  }
  return "server-error";
}
