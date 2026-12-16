import { z } from "zod";

import { TokenFeatures } from "@metabase/client/domain/session-properties";
import { Edition, StoredServerVersion } from "@metabase/client/version/tag";

// `email` reads as `null` off a record written before it was kept, until `auth login` or `auth list`
// probes the user again.
export const ProbedUser = z.object({
  id: z.number().int(),
  name: z.string(),
  email: z.string().nullable().default(null),
  isAdmin: z.boolean(),
});
export type ProbedUser = z.infer<typeof ProbedUser>;

// The raw probe, never anything derived from it: a profile built from a stale derivation would
// outlive the client that wrote it. `edition`, `date` and `hash` read as `null` off a record
// written before they were kept.
export const ProfileLastProbe = z.object({
  at: z.iso.datetime(),
  version: StoredServerVersion,
  edition: Edition.nullable().default(null),
  date: z.string().nullable().default(null),
  hash: z.string().nullable().default(null),
  tokenFeatures: TokenFeatures.nullable(),
  user: ProbedUser,
});
export type ProfileLastProbe = z.infer<typeof ProfileLastProbe>;

// An older CLI stored a development build's version as `null`, keeping no tag to place it by; such a
// probe reads as absent so the next command probes afresh.
const UntaggedLastProbe = z
  .object({ version: z.null() })
  .loose()
  .transform(() => null);

export const ProfileFailureKind = z.enum(["auth", "network", "server"]);
export type ProfileFailureKind = z.infer<typeof ProfileFailureKind>;

export const ProfileLastFailure = z.object({
  at: z.iso.datetime(),
  kind: ProfileFailureKind,
  reason: z.string(),
});
export type ProfileLastFailure = z.infer<typeof ProfileLastFailure>;

// Non-secret OAuth credential metadata persisted in the profile record. The access/refresh tokens
// themselves live in the OS keychain when available; `accessToken`/`refreshToken` are inlined here
// only as the plaintext-file fallback, mirroring how `apiKey` is handled.
export const ProfileOAuth = z
  .object({
    accessToken: z.string().nullable(),
    refreshToken: z.string().nullable(),
    expiresAt: z.iso.datetime(),
    clientId: z.string(),
  })
  .loose();
export type ProfileOAuth = z.infer<typeof ProfileOAuth>;

export const ProfileAuthMethod = z.enum(["oauth", "apiKey"]);
export type ProfileAuthMethod = z.infer<typeof ProfileAuthMethod>;

// `.loose()` so fields written by a newer CLI survive an older CLI's read-modify-write of the
// shared profiles.json. Every write path round-trips the whole file; a strict-strip schema would
// silently drop unknown keys (e.g. a future `oauth`-style block) and force a re-login.
export const ProfileRecord = z
  .object({
    name: z.string(),
    url: z.string(),
    apiKey: z.string().nullable(),
    oauth: ProfileOAuth.nullable().default(null),
    worktree: z.string().nullable().default(null),
    lastProbe: z.union([ProfileLastProbe, UntaggedLastProbe]).nullable(),
    lastFailure: ProfileLastFailure.nullable(),
  })
  .loose();
export type ProfileRecord = z.infer<typeof ProfileRecord>;

export const ProfilesFile = z
  .object({
    profiles: z.array(ProfileRecord),
  })
  .loose();
export type ProfilesFile = z.infer<typeof ProfilesFile>;

// Which mechanism the profile is configured with — not whether its secret currently resolves.
export function profileAuthMethod(record: ProfileRecord): ProfileAuthMethod {
  return record.oauth !== null ? "oauth" : "apiKey";
}
