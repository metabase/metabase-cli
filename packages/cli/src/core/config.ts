import {
  type Credential,
  type CredentialRefresher,
  isOAuthExpired,
  type OAuthCredential,
} from "@metabase/client/auth/credential";
import { refreshOAuthCredential } from "@metabase/client/auth/oauth-session";
import { ConfigError } from "@metabase/client/errors";
import type { WorktreeChoice } from "@metabase/client/http/transport";
import { maskUserinfo, normalizeUrl, requestBase } from "@metabase/client/url";
import { z } from "zod";

import { CodedConfigError } from "../runtime/coded-config-error";
import { apiKeyFromStdin, apiKeyReadsStdin } from "../runtime/input";
import { interruptSignal } from "../runtime/interrupt";
import { USER_AGENT } from "./user-agent";
import { DEFAULT_PROFILE } from "./auth/default-profile";
import {
  readProfileCredential,
  readProfileRecord,
  resolveRecordCredential,
  writeOAuthProfile,
} from "./auth/storage";
import { ENV_API_KEY, ENV_PROFILE, ENV_URL, ENV_WORKTREE_ID, readEnv } from "./env";
import { reloginAdvice } from "./failure-reason";
import { atPastHostRefusal } from "./userinfo";

type ValueSource = "flag" | "env" | "stored";

// Where each part of the configuration came from; a profile no flag or environment variable names is
// the default one.
export interface ConfigSources {
  profile: "flag" | "env" | "default";
  url: ValueSource;
  credential: ValueSource;
}

export interface ConfigFlags {
  profile?: string;
  url?: string;
  apiKey?: string;
  worktree?: string;
}

export interface ResolvedConfig {
  url: string;
  credential: Credential;
  profile: string;
  sources: ConfigSources;
  worktree: WorktreeChoice | null;
}

interface EnvCredentials {
  url: string | null;
  apiKey: string | null;
}

interface ProfileResolution {
  name: string;
  source: ConfigSources["profile"];
}

interface UrlResolution {
  value: string;
  source: ValueSource;
}

interface CredentialResolution {
  credential: Credential;
  source: ValueSource;
}

// Not `Pick`, which keeps the keys optional and so refuses parsed flags that hold a key unset.
type UrlFlags = { [Key in "profile" | "url"]: ConfigFlags[Key] };

interface IssuedOAuth {
  issuerUrl: string;
  credential: OAuthCredential;
}

interface UnsavedRefresh extends IssuedOAuth {
  reason: string;
}

// Rotated tokens the keychain refused. The server has consumed the stored refresh token, so a later
// refresh in the same command must start from these.
const unsavedRefreshByProfile = new Map<string, UnsavedRefresh>();

export function consumeUnsavedRefreshWarnings(): string[] {
  const messages = [...unsavedRefreshByProfile].map(
    ([profile, { reason }]) =>
      `warning: OS keychain unavailable (${reason}); the refreshed login for profile "${profile}" could not be saved, so the next command will need \`mb auth login --profile ${profile}\``,
  );
  unsavedRefreshByProfile.clear();
  return messages;
}

export function resolveProfileName(profileFlag: string | undefined): string {
  return resolveProfile(profileFlag).name;
}

export function explicitProfileName(profileFlag: string | undefined): string | null {
  const profile = resolveProfile(profileFlag);
  return profile.source === "default" ? null : profile.name;
}

function resolveProfile(profileFlag: string | undefined): ProfileResolution {
  if (profileFlag) {
    return { name: profileFlag, source: "flag" };
  }
  const env = readEnv(ENV_PROFILE);
  if (env) {
    return { name: env, source: "env" };
  }
  return { name: DEFAULT_PROFILE, source: "default" };
}

const WorktreeText = z.union([
  z.literal("main"),
  z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .transform(Number),
]);

export function parseWorktree(text: string, origin: string): WorktreeChoice {
  const parsed = WorktreeText.safeParse(text);
  if (!parsed.success) {
    throw new CodedConfigError(
      "usage.invalid-value",
      `invalid ${origin}: "${text}" (expected main or a positive integer worktree id)`,
    );
  }
  return parsed.data;
}

export function chosenWorktree(flag: string | undefined): WorktreeChoice | null {
  if (flag) {
    return parseWorktree(flag, "--worktree");
  }
  const env = readEnv(ENV_WORKTREE_ID);
  return env ? parseWorktree(env, ENV_WORKTREE_ID) : null;
}

// The profile's worktree comes last. A worktree id belongs to one server, so it applies only while
// the profile supplies the URL or the credential and the command connects to the profile's URL.
function resolveWorktree(
  flag: string | undefined,
  profile: string,
  stored: string | null,
): WorktreeChoice | null {
  const chosen = chosenWorktree(flag);
  if (chosen !== null || stored === null) {
    return chosen;
  }
  return parseWorktree(stored, `worktree of profile "${profile}"`);
}

export function readEnvCredentials(): EnvCredentials {
  return {
    url: readEnv(ENV_URL) ?? null,
    apiKey: readEnv(ENV_API_KEY) ?? null,
  };
}

// No URL or no credential resolves for the profile. Distinct from other config errors so a caller
// that reports its own outcome, such as `ci run`, can end with that outcome rather than a config error.
export class NotAuthenticatedError extends CodedConfigError {
  constructor(message: string) {
    super("auth.not-logged-in", message);
  }
}

export async function resolveConfig(flags: ConfigFlags): Promise<ResolvedConfig> {
  const flagKey = apiKeyReadsStdin(flags.apiKey)
    ? await apiKeyFromStdin(interruptSignal)
    : flags.apiKey;
  const { name: profile, source: profileSource } = resolveProfile(flags.profile);
  const env = readEnvCredentials();
  const hasUrl = Boolean(flags.url ?? env.url);
  const hasKey = Boolean(flagKey ?? env.apiKey);

  const record = hasUrl && hasKey ? null : await readProfileRecord(profile);
  const stored = record === null ? null : resolveRecordCredential(record);

  const url = resolveUrl(flags.url, env.url, stored?.url);
  const credential = resolveCredential(flagKey, env.apiKey, stored?.credential);

  if (url === null || credential === null) {
    const hint = await failureHintForProfile(profile);
    throw new NotAuthenticatedError(
      `Not authenticated for profile "${profile}". Run \`mb auth login\`, set ${ENV_URL}/${ENV_API_KEY}, or pass --url/--api-key.${hint}`,
    );
  }

  const normalizedUrl = normalizeUrl(url.value);
  const connectsToRecordUrl = record !== null && serverUrlKey(record.url) === normalizedUrl;
  const storedWorktree = connectsToRecordUrl ? record.worktree : null;
  const worktree = resolveWorktree(flags.worktree, profile, storedWorktree);
  // OAuth credentials are always loaded from a stored profile, so stored?.url is the issuer the
  // refresh token is bound to — refresh against that, never a (possibly --url-overridden) request URL.
  assertOAuthUrlMatchesIssuer(credential.credential, stored?.url, normalizedUrl, profile);
  const fresh = await ensureFreshCredential(profile, credential.credential, stored?.url);

  return {
    url: normalizedUrl,
    credential: fresh,
    profile,
    sources: { profile: profileSource, url: url.source, credential: credential.source },
    worktree,
  };
}

// The form two URLs naming one server share, for finding what a profile holds for a URL. `null` for a
// URL the client refuses, which names no server, so a lookup by it misses rather than failing.
export function serverUrlKey(url: string): string | null {
  try {
    return normalizeUrl(url);
  } catch (error) {
    if (error instanceof ConfigError) {
      return null;
    }
    throw error;
  }
}

// The URL alone, by the same precedence as `resolveConfig`, for a command that only names the
// server, as a link does: it reads no credential, so it never refreshes one over the network. It
// is the base every request goes below, so a path appended to it never lands inside a query or a
// fragment. A link shows the host, so a URL whose password would stand there is refused, judged
// before the query and fragment are dropped, as they may hold the rest of it. The `@` check reads
// only positions, so it runs before the client parses the URL: where the start of the password reads
// as a port, that parse refuses the URL without naming the `@`.
export async function resolveServerUrl(flags: UrlFlags): Promise<string> {
  const profile = resolveProfileName(flags.profile);
  const env = readEnvCredentials();
  const record = flags.url || env.url ? null : await readProfileRecord(profile);
  const url = resolveUrl(flags.url, env.url, record?.url);
  if (url === null) {
    throw new NotAuthenticatedError(
      `No Metabase URL for profile "${profile}". Run \`mb auth login --profile ${profile}\`, set ${ENV_URL}, or pass --url.`,
    );
  }
  const refusal = atPastHostRefusal(url.value);
  if (refusal !== null) {
    throw new CodedConfigError(
      "usage.invalid-value",
      `the Metabase URL is not a valid URL: ${refusal}`,
    );
  }
  return requestBase(normalizeUrl(url.value));
}

// A stored OAuth credential's bearer/refresh tokens are bound to the issuer that minted them.
// Refuse to send them to a different host named by --url/MB_URL: that would leak the bearer
// token to the foreign host, and the 401-refresh loop would keep minting fresh tokens for it too.
// API-key credentials are unaffected (and only OAuth credentials ever come from a stored profile).
function assertOAuthUrlMatchesIssuer(
  credential: Credential,
  issuerUrl: string | undefined,
  requestUrl: string,
  profile: string,
): void {
  if (credential.kind !== "oauth" || issuerUrl === undefined) {
    return;
  }
  const issuer = normalizeUrl(issuerUrl);
  if (issuer === requestUrl) {
    return;
  }
  const shown = maskUserinfo(requestUrl);
  throw new CodedConfigError(
    "usage.conflicting-flags",
    `profile "${profile}" is a browser-login (OAuth) profile bound to ${maskUserinfo(issuer)}, but the request URL is ${shown}. ` +
      `Drop --url/${ENV_URL} to use the profile's own URL, or run \`mb auth login --url ${shown}\` to authenticate there.`,
  );
}

// Proactively refresh a stored OAuth credential that has reached its expiry, persisting the rotated
// tokens so the next invocation starts fresh. API-key credentials pass through untouched.
async function ensureFreshCredential(
  profile: string,
  credential: Credential,
  issuerUrl: string | undefined,
): Promise<Credential> {
  if (credential.kind !== "oauth" || issuerUrl === undefined) {
    return credential;
  }
  if (!isOAuthExpired(credential, Date.now())) {
    return credential;
  }
  let refreshed: OAuthCredential;
  try {
    refreshed = await refreshOAuthCredential(issuerUrl, credential, Date.now(), USER_AGENT);
  } catch {
    // Best-effort: a failed network refresh (server blip, offline) falls back to the existing
    // credential and lets the reactive 401-refresh retry, rather than failing every command.
    return credential;
  }
  // The rotated refresh token now in hand is the only valid copy — the server has consumed the old
  // one. A persist failure must surface, and a keychain that refuses the rotated tokens is reported
  // as a warning, so a grant stranded by the consumed token is never hidden.
  await persistRefreshed(profile, issuerUrl, refreshed);
  return refreshed;
}

async function refreshAndPersist(
  profile: string,
  issuerUrl: string,
  credential: OAuthCredential,
): Promise<OAuthCredential> {
  const refreshed = await refreshOAuthCredential(issuerUrl, credential, Date.now(), USER_AGENT);
  await persistRefreshed(profile, issuerUrl, refreshed);
  return refreshed;
}

async function persistRefreshed(
  profile: string,
  issuerUrl: string,
  refreshed: OAuthCredential,
): Promise<void> {
  // A refresh has nobody to ask, so only a profile already in the plaintext file keeps its rotated
  // tokens there.
  const location = await writeOAuthProfile(issuerUrl, refreshed, profile);
  if (location.backend === "unsaved") {
    unsavedRefreshByProfile.set(profile, {
      issuerUrl,
      credential: refreshed,
      reason: location.reason,
    });
    return;
  }
  unsavedRefreshByProfile.delete(profile);
}

async function currentOAuthCredential(profile: string): Promise<IssuedOAuth | null> {
  const unsaved = unsavedRefreshByProfile.get(profile);
  if (unsaved !== undefined) {
    return unsaved;
  }
  const stored = await readProfileCredential(profile);
  if (stored === null || stored.credential.kind !== "oauth") {
    return null;
  }
  return { issuerUrl: stored.url, credential: stored.credential };
}

// Reactive refresher handed to the HTTP client: on a 401 it reloads the OAuth credential (picking up
// any rotated refresh token, stored or refused by the keychain), refreshes against the credential's
// own issuer URL, persists, and returns the new credential. A refresh the server rejects
// (revoked/expired grant) is terminal for this credential, so the error tells the user how to recover.
export function createCredentialRefresher(profile: string): CredentialRefresher {
  return async () => {
    const current = await currentOAuthCredential(profile);
    if (current === null) {
      return null;
    }
    try {
      return await refreshAndPersist(profile, current.issuerUrl, current.credential);
    } catch (error) {
      if (error instanceof ConfigError) {
        throw new CodedConfigError(
          "auth.not-logged-in",
          `${error.message} — run \`mb auth login --profile ${profile}\` to log in again`,
        );
      }
      throw error;
    }
  };
}

async function failureHintForProfile(profile: string): Promise<string> {
  const record = await readProfileRecord(profile);
  if (record === null || record.lastFailure === null) {
    return "";
  }
  if (record.lastProbe !== null && record.lastProbe.at >= record.lastFailure.at) {
    return "";
  }
  return ` profile "${profile}" last verify failed: ${reloginAdvice(profile, record.lastFailure.reason)}`;
}

function resolveUrl(
  flag: string | undefined,
  env: string | null,
  stored: string | undefined,
): UrlResolution | null {
  if (flag) {
    return { value: flag, source: "flag" };
  }
  if (env) {
    return { value: env, source: "env" };
  }
  if (stored) {
    return { value: stored, source: "stored" };
  }
  return null;
}

function resolveCredential(
  flagKey: string | undefined,
  envKey: string | null,
  stored: Credential | undefined,
): CredentialResolution | null {
  if (flagKey) {
    return { credential: { kind: "apiKey", apiKey: flagKey }, source: "flag" };
  }
  if (envKey) {
    return { credential: { kind: "apiKey", apiKey: envKey }, source: "env" };
  }
  if (stored) {
    return { credential: stored, source: "stored" };
  }
  return null;
}
