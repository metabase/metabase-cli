import { z } from "zod";

import type { Features } from "../version/features";

const ServerVersion = z
  .object({
    tag: z.string(),
    date: z.string().optional(),
    hash: z.string().optional(),
  })
  .loose();

export const TokenFeatures = z.record(z.string(), z.boolean());
export type TokenFeatures = z.infer<typeof TokenFeatures>;

export const SessionProperties = z
  .object({
    version: ServerVersion,
    "token-features": TokenFeatures.optional(),
  })
  .loose();
export type SessionProperties = z.infer<typeof SessionProperties>;

// Kept apart from `SessionProperties` because the shared probe parses with that one, and a setting
// only some callers read must not be able to fail every probe.
export const SessionSettings = SessionProperties.extend({
  "has-user-setup": z.boolean(),
  // Cleared once setup completes.
  "setup-token": z.string().nullable(),
  // Readable by a settings manager only.
  "site-name": z.string().optional(),
  // The instance's id: public before setup, and fixed for the server's life when it starts with one
  // set, since the API cannot change it.
  "analytics-uuid": z.string(),
  // `null` where the server has neither switch to report, as on a server before 60.1.
  "mcp-enabled?": z.boolean().nullable(),
  "ai-features-enabled?": z.boolean().nullable(),
  // Absent on OSS and for an anonymous caller; `null` from v66 when the license lacks remote sync.
  "git-sync-enabled": z.boolean().nullable().optional(),
});
export type SessionSettings = z.infer<typeof SessionSettings>;

// A server without `gitSyncSettingNames` names the git-sync settings `remote-sync-*`, and a 66 patch
// release may carry the `git-sync-*` names instead. The values are left to the schema the answer is
// read into, which checks each under its `git-sync-*` name, so a read checks only the settings it
// declares.
const GitSyncSettingsWireV66 = SessionProperties.extend({
  "remote-sync-branch": z.unknown().optional(),
  "remote-sync-url": z.unknown().optional(),
  "remote-sync-enabled": z.unknown().optional(),
  "remote-sync-type": z.unknown().optional(),
});

// The `git-sync-*` keys the answer carries are spread last, so they win over the `remote-sync-*`
// ones.
function fromWireV66({
  "remote-sync-branch": branch,
  "remote-sync-url": url,
  "remote-sync-enabled": enabled,
  "remote-sync-type": syncType,
  ...properties
}: z.infer<typeof GitSyncSettingsWireV66>): SessionProperties {
  return {
    "git-sync-branch": branch,
    "git-sync-url": url,
    "git-sync-enabled": enabled,
    "git-sync-type": syncType,
    ...properties,
  };
}

/**
 * Reads `properties`, a schema of the session properties, from a server with `features`, as a
 * server with `gitSyncSettingNames` answers them: the git-sync settings under their `git-sync-*`
 * names, and under no `remote-sync-*` name.
 */
export function sessionPropertiesSchema<T extends SessionProperties>(
  properties: z.ZodType<T, SessionProperties>,
  features: Features,
): z.ZodType<T> {
  if (features.gitSyncSettingNames) {
    return properties;
  }
  return GitSyncSettingsWireV66.transform(fromWireV66).pipe(properties);
}

// A 60 server reports the AI switches from 60.1 on, so through 60 either may be absent, which reads
// as `null`: the server cannot say.
const SessionSettingsWireV60 = SessionSettings.extend({
  "mcp-enabled?": z.boolean().nullable().optional(),
  "ai-features-enabled?": z.boolean().nullable().optional(),
});

function fromWireV60(wire: z.infer<typeof SessionSettingsWireV60>): SessionSettings {
  return {
    ...wire,
    "mcp-enabled?": wire["mcp-enabled?"] ?? null,
    "ai-features-enabled?": wire["ai-features-enabled?"] ?? null,
  };
}

/** The shape `GET /api/session/properties` answers on a server with `features`, read as `SessionSettings`. */
export function sessionSettingsSchema(features: Features): z.ZodType<SessionSettings> {
  const settings = features.aiFeatureSwitches
    ? SessionSettings
    : SessionSettingsWireV60.transform(fromWireV60);
  return sessionPropertiesSchema(settings, features);
}
