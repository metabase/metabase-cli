import { Entry } from "@napi-rs/keyring";
import { promises as fs } from "node:fs";
import { dirname, join } from "node:path";

import type { Credential, OAuthCredential } from "@metabase/client/auth/credential";
import {
  ConfigError,
  errorMessage,
  isFileNotFoundError,
  ValidationError,
} from "@metabase/client/errors";
import { parseJsonResult } from "@metabase/client/json";
import type { ServerInfo } from "@metabase/client/version/probe";

import { isSystemError } from "../../runtime/input";
import { ENV_DISABLE_KEYRING, readEnv } from "../env";
import { configDir } from "../paths";
import { maskUrlUserinfo } from "../userinfo";
import { DEFAULT_PROFILE } from "./default-profile";
import {
  ProfileLastFailure,
  ProfileLastProbe,
  ProfilesFile,
  type ProbedUser,
  type ProfileFailureKind,
  type ProfileOAuth,
  type ProfileRecord,
} from "./profile-record";

const KEYRING_SERVICE = "metabase-cli";
const PROFILES_FILE = "profiles.json";
const LEGACY_CREDENTIALS_FILE = "credentials.json";
const LEGACY_REJECTIONS_FILE = "rejections.json";
const PROFILES_FILE_MODE = 0o600;
const PROFILES_DIR_MODE = 0o700;
// Every profile's account starts `profile:`, so the keychain check never touches a profile's secret.
const KEYCHAIN_CHECK_ACCOUNT = "doctor:keychain-check";
const KEYCHAIN_CHECK_VALUE = "metabase-cli keychain check";

export const LEGACY_STORAGE_NOTICE =
  "Old profile storage detected and ignored; re-run `mb auth login` for each profile.";

export const KEYCHAIN_RESIDUAL_NOTICE =
  "warning: could not remove one or more secrets from the OS keychain; a stored token may remain — remove it manually or retry.";

type ProfileApiKeyAccount = `profile:${string}:apiKey`;
type ProfileOAuthAccessAccount = `profile:${string}:oauthAccess`;
type ProfileOAuthRefreshAccount = `profile:${string}:oauthRefresh`;
type CredentialAccount =
  | ProfileApiKeyAccount
  | ProfileOAuthAccessAccount
  | ProfileOAuthRefreshAccount;

export const account = {
  profileApiKey: (profile: string): ProfileApiKeyAccount => `profile:${profile}:apiKey`,
  profileOAuthAccess: (profile: string): ProfileOAuthAccessAccount =>
    `profile:${profile}:oauthAccess`,
  profileOAuthRefresh: (profile: string): ProfileOAuthRefreshAccount =>
    `profile:${profile}:oauthRefresh`,
} as const;

interface KeyringLocation {
  backend: "keyring";
  service: string;
  account: CredentialAccount;
}

type KeyringFallbackReason = "disabled" | "unavailable";

export interface FileLocation {
  backend: "file";
  path: string;
  account: CredentialAccount;
  reason: KeyringFallbackReason;
}

interface UnsavedCredential {
  backend: "unsaved";
  reason: string;
}

export type CredentialLocation = KeyringLocation | FileLocation | UnsavedCredential;

export interface KeyringUnavailable {
  reason: string;
  path: string;
}

export type PlaintextConsent = (unavailable: KeyringUnavailable) => Promise<boolean>;

export const withoutConsent: PlaintextConsent = () => Promise.resolve(false);

export const allowPlaintext: PlaintextConsent = () => Promise.resolve(true);

interface KeyringReached {
  kind: "reached";
}

interface KeyringDisabled {
  kind: "disabled";
}

interface KeyringFailed {
  kind: "failed";
  reason: string;
}

export type KeyringCall = KeyringReached | KeyringDisabled | KeyringFailed;

type KeyringAccount = CredentialAccount | typeof KEYCHAIN_CHECK_ACCOUNT;

export interface Profile {
  url: string;
  apiKey: string;
}

interface ResolvedCredential {
  url: string;
  credential: Credential;
}

interface ProbeWriteInput {
  user: ProbedUser;
  server: ServerInfo;
}

let legacyWarningPending = false;
let keychainResidualPending = false;

export function profilesFilePath(): string {
  return join(configDir(), PROFILES_FILE);
}

export function consumeLegacyStorageWarning(): string | null {
  if (!legacyWarningPending) {
    return null;
  }
  legacyWarningPending = false;
  return LEGACY_STORAGE_NOTICE;
}

// Surfaced after a logout/credential switch when a keyring-backed secret could not be confirmed
// removed (e.g. the OS vault was locked), so the user knows a token may still be on disk in the
// keychain. Cleared on read, like the legacy-storage notice.
export function consumeKeychainResidualWarning(): string | null {
  if (!keychainResidualPending) {
    return null;
  }
  keychainResidualPending = false;
  return KEYCHAIN_RESIDUAL_NOTICE;
}

function keyringEnabled(): boolean {
  return readEnv(ENV_DISABLE_KEYRING) !== "1";
}

// @napi-rs/keyring surfaces every backend failure (no service, locked vault,
// permission denied, ambiguous entry, programming-side `Invalid`) as a plain
// Error with a human message and no machine-readable discriminator, so every
// throw counts as an unavailable keychain.
function callKeyring(key: KeyringAccount, call: (entry: Entry) => unknown): KeyringCall {
  if (!keyringEnabled()) {
    return { kind: "disabled" };
  }
  try {
    call(new Entry(KEYRING_SERVICE, key));
    return { kind: "reached" };
  } catch (error) {
    return { kind: "failed", reason: errorMessage(error) };
  }
}

// Building an Entry need not reach the backend (macOS opens the keychain lazily), so the probe reads
// the profile's entry, which fails wherever the write would. Answers why the read failed, or null
// when it worked or the keychain is disabled.
export function probeKeyring(name: string): string | null {
  const probe = callKeyring(account.profileApiKey(name), (entry) => entry.getPassword());
  return probe.kind === "failed" ? probe.reason : null;
}

// Reads the keychain entries that hold `record`'s secret, as resolving it does, so a keychain that
// serves the test entry and refuses the profile's own is told apart from one that lacks the secret.
// Answers the first refusal, else `reached`.
export function probeRecordKeyring(record: ProfileRecord): KeyringCall {
  const accounts: CredentialAccount[] =
    record.oauth === null
      ? [account.profileApiKey(record.name)]
      : [account.profileOAuthAccess(record.name), account.profileOAuthRefresh(record.name)];
  for (const key of accounts) {
    const read = callKeyring(key, (entry) => entry.getPassword());
    if (read.kind !== "reached") {
      return read;
    }
  }
  return { kind: "reached" };
}

// Writes a test entry, reads it back and deletes it. The delete runs whatever the write and the read
// did, and a failure of either is reported before the delete's.
export function checkKeyring(): KeyringCall {
  const roundTrip = callKeyring(KEYCHAIN_CHECK_ACCOUNT, (entry) => {
    entry.setPassword(KEYCHAIN_CHECK_VALUE);
    if (entry.getPassword() !== KEYCHAIN_CHECK_VALUE) {
      throw new Error("the test entry read back a different value");
    }
  });
  const removal = callKeyring(KEYCHAIN_CHECK_ACCOUNT, (entry) => entry.deletePassword());
  return roundTrip.kind === "reached" ? removal : roundTrip;
}

function tryReadKeyring(key: CredentialAccount): string | null | undefined {
  if (!keyringEnabled()) {
    return undefined;
  }
  try {
    return new Entry(KEYRING_SERVICE, key).getPassword();
  } catch {
    return undefined;
  }
}

// "skipped" — keyring disabled, nothing to do; "removed"/"absent" — delete succeeded (entry
// existed or not); "failed" — the backend threw, so we cannot confirm the secret is gone.
type KeyringRemoval = "skipped" | "removed" | "absent" | "failed";

function removeKeyringEntry(key: CredentialAccount): KeyringRemoval {
  if (!keyringEnabled()) {
    return "skipped";
  }
  try {
    return new Entry(KEYRING_SERVICE, key).deletePassword() ? "removed" : "absent";
  } catch {
    return "failed";
  }
}

// Puts back an entry read before a write: a secret is written again, a `null` (no entry) is removed,
// and an `undefined` (the read failed) leaves the entry alone, since nothing says what was there.
function restoreKeyringEntry(key: CredentialAccount, previous: string | null | undefined): void {
  if (previous === undefined) {
    return;
  }
  if (previous === null) {
    removeKeyringEntry(key);
    return;
  }
  callKeyring(key, (entry) => entry.setPassword(previous));
}

async function readProfilesFile(): Promise<ProfilesFile> {
  const path = profilesFilePath();
  let raw: string;
  try {
    raw = await fs.readFile(path, "utf8");
  } catch (error) {
    if (isFileNotFoundError(error)) {
      await detectLegacyArtifacts();
      return { profiles: [] };
    }
    if (isSystemError(error)) {
      throw new ConfigError(`${path} could not be read (${error.code})`);
    }
    throw error;
  }
  const parsed = parseJsonResult(raw, ProfilesFile, { source: path });
  if (parsed.ok) {
    return parsed.value;
  }
  if (parsed.error instanceof ValidationError) {
    legacyWarningPending = true;
    return { profiles: [] };
  }
  // The parser's message quotes the text around the fault, which can be a plaintext secret.
  throw new ConfigError(`${path} is not valid JSON`);
}

async function detectLegacyArtifacts(): Promise<void> {
  const legacyCredentials = join(configDir(), LEGACY_CREDENTIALS_FILE);
  const legacyRejections = join(configDir(), LEGACY_REJECTIONS_FILE);
  const [credentialsExists, rejectionsExists] = await Promise.all([
    fileExists(legacyCredentials),
    fileExists(legacyRejections),
  ]);
  if (credentialsExists || rejectionsExists) {
    legacyWarningPending = true;
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await fs.access(path);
    return true;
  } catch {
    return false;
  }
}

// One read-modify-write of the profiles file at a time within this process: a probe saved while a
// token refresh runs would otherwise rename back a file it read before the rotated token landed,
// and the two would share one temp path.
let profilesFileQueue: Promise<unknown> = Promise.resolve();

function exclusively<T>(update: () => Promise<T>): Promise<T> {
  const result = profilesFileQueue.then(update);
  profilesFileQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

async function writeProfilesFile(file: ProfilesFile): Promise<void> {
  const path = profilesFilePath();
  if (file.profiles.length === 0) {
    await fs.unlink(path).catch(() => undefined);
    await cleanupLegacyFiles();
    return;
  }
  await fs.mkdir(dirname(path), { recursive: true, mode: PROFILES_DIR_MODE });
  // Write to a per-process temp file and atomically rename it into place. A crash or a concurrent
  // writer can then never leave a half-written profiles.json — which readProfilesFile would treat
  // as corrupt and discard, silently wiping every stored profile. (Another process may still
  // overwrite a just-rotated token, but the client's reactive 401-refresh recovers that.)
  const tmpPath = `${path}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(file, null, 2) + "\n", { mode: PROFILES_FILE_MODE });
  if (process.platform !== "win32") {
    await fs.chmod(tmpPath, PROFILES_FILE_MODE);
  }
  try {
    await fs.rename(tmpPath, path);
  } catch (error) {
    // Don't leave a plaintext-token temp file behind if the rename fails.
    await fs.unlink(tmpPath).catch(() => undefined);
    throw error;
  }
  await cleanupLegacyFiles();
}

async function cleanupLegacyFiles(): Promise<void> {
  await Promise.all([
    fs.unlink(join(configDir(), LEGACY_CREDENTIALS_FILE)).catch(() => undefined),
    fs.unlink(join(configDir(), LEGACY_REJECTIONS_FILE)).catch(() => undefined),
  ]);
}

function findRecord(file: ProfilesFile, name: string): ProfileRecord | null {
  return file.profiles.find((entry) => entry.name === name) ?? null;
}

// Whether the given side's secret lives in the OS keyring (its inline copy is null) rather than in
// the file — the only case where a failed keyring delete can leave a residual secret behind.
function sideIsKeyringBacked(record: ProfileRecord, side: "apiKey" | "oauth"): boolean {
  return side === "oauth"
    ? record.oauth !== null && record.oauth.accessToken === null
    : record.oauth === null && record.apiKey === null;
}

// Either kind of secret in the file was put there with the user's agreement.
export function isFileBacked(record: ProfileRecord | null): boolean {
  if (record === null) {
    return false;
  }
  return record.apiKey !== null || (record.oauth !== null && record.oauth.accessToken !== null);
}

// Flag a residual-secret warning only when a keyring delete failed for a side that was actually
// keyring-backed. Inline secrets are dropped with the record, so a failed delete there is harmless —
// warning on it would be a false positive on every login on a keyring-less host.
function flagResidualIfUnconfirmed(
  existing: ProfileRecord | null,
  cleared: "apiKey" | "oauth",
  removals: KeyringRemoval[],
): void {
  if (existing === null || !removals.includes("failed")) {
    return;
  }
  if (sideIsKeyringBacked(existing, cleared)) {
    keychainResidualPending = true;
  }
}

function fileLocation(key: CredentialAccount): FileLocation {
  return {
    backend: "file",
    path: profilesFilePath(),
    account: key,
    reason: keyringEnabled() ? "unavailable" : "disabled",
  };
}

export function keyringFallbackWarning(location: FileLocation): string {
  const cause =
    location.reason === "disabled"
      ? `OS keychain disabled via ${ENV_DISABLE_KEYRING}`
      : "OS keychain unavailable";
  return `warning: ${cause}; credentials stored as plaintext at ${location.path}`;
}

// A profile already in the plaintext file was stored there with the user's agreement, so it is
// re-saved there without asking.
async function persistSecret(
  key: CredentialAccount,
  value: string,
  consent: PlaintextConsent,
  fileBacked: boolean,
): Promise<CredentialLocation> {
  const write = callKeyring(key, (entry) => entry.setPassword(value));
  if (write.kind === "reached") {
    return { backend: "keyring", service: KEYRING_SERVICE, account: key };
  }
  if (write.kind === "failed" && !fileBacked) {
    const agreed = await consent({ reason: write.reason, path: profilesFilePath() });
    if (!agreed) {
      return { backend: "unsaved", reason: write.reason };
    }
  }
  return fileLocation(key);
}

function resolveSecret(key: CredentialAccount, inline: string | null): string | null {
  // The inline (file) copy is written only when the keyring write failed, so when it is present it
  // is authoritative — a stale keyring entry from a since-recovered vault must not shadow it.
  if (inline !== null) {
    return inline;
  }
  return tryReadKeyring(key) ?? null;
}

export async function readProfileCredential(
  name: string = DEFAULT_PROFILE,
): Promise<ResolvedCredential | null> {
  const file = await readProfilesFile();
  const record = findRecord(file, name);
  if (record === null) {
    return null;
  }
  return resolveRecordCredential(record);
}

export function resolveRecordCredential(record: ProfileRecord): ResolvedCredential | null {
  if (record.oauth !== null) {
    const accessToken = resolveSecret(
      account.profileOAuthAccess(record.name),
      record.oauth.accessToken,
    );
    const refreshToken = resolveSecret(
      account.profileOAuthRefresh(record.name),
      record.oauth.refreshToken,
    );
    if (accessToken === null || refreshToken === null) {
      return null;
    }
    return {
      url: record.url,
      credential: {
        kind: "oauth",
        accessToken,
        refreshToken,
        expiresAt: record.oauth.expiresAt,
        clientId: record.oauth.clientId,
      },
    };
  }
  const apiKey = resolveSecret(account.profileApiKey(record.name), record.apiKey);
  if (apiKey === null) {
    return null;
  }
  return { url: record.url, credential: { kind: "apiKey", apiKey } };
}

export async function readProfileRecord(
  name: string = DEFAULT_PROFILE,
): Promise<ProfileRecord | null> {
  const file = await readProfilesFile();
  return findRecord(file, name);
}

export async function listProfileRecords(): Promise<ProfileRecord[]> {
  const file = await readProfilesFile();
  return file.profiles;
}

export async function listProfileNames(): Promise<string[]> {
  const file = await readProfilesFile();
  return file.profiles.map((entry) => entry.name);
}

async function upsertRecord(
  file: ProfilesFile,
  name: string,
  updated: ProfileRecord,
): Promise<void> {
  const exists = findRecord(file, name) !== null;
  const profiles = exists
    ? file.profiles.map((entry) => (entry.name === name ? updated : entry))
    : [...file.profiles, updated];
  await writeProfilesFile({ ...file, profiles });
}

export async function writeProfile(
  profile: Profile,
  name: string = DEFAULT_PROFILE,
  consent: PlaintextConsent = withoutConsent,
): Promise<CredentialLocation> {
  return exclusively(async () => {
    const fileBacked = isFileBacked(await readProfileRecord(name));
    const location = await persistSecret(
      account.profileApiKey(name),
      profile.apiKey,
      consent,
      fileBacked,
    );
    if (location.backend === "unsaved") {
      return location;
    }
    // Read after the consent prompt, which can wait on a human while another process writes the file.
    const file = await readProfilesFile();
    const existing = findRecord(file, name);
    const inlineApiKey = location.backend === "file" ? profile.apiKey : null;
    // Drop any stale keyring entry so a recovered vault can't later shadow the file copy with an
    // out-of-date secret.
    if (location.backend === "file") {
      flagResidualIfUnconfirmed(existing, "apiKey", [
        removeKeyringEntry(account.profileApiKey(name)),
      ]);
    }
    // Switching a profile to an API key clears any prior OAuth credential it held.
    flagResidualIfUnconfirmed(existing, "oauth", [
      removeKeyringEntry(account.profileOAuthAccess(name)),
      removeKeyringEntry(account.profileOAuthRefresh(name)),
    ]);
    // A failure recorded against the old credential says nothing of this one.
    const updated: ProfileRecord =
      existing === null
        ? {
            name,
            url: profile.url,
            apiKey: inlineApiKey,
            oauth: null,
            worktree: null,
            lastProbe: null,
            lastFailure: null,
          }
        : { ...existing, url: profile.url, apiKey: inlineApiKey, oauth: null, lastFailure: null };
    await upsertRecord(file, name, updated);
    return location;
  });
}

export async function writeOAuthProfile(
  url: string,
  credential: OAuthCredential,
  name: string = DEFAULT_PROFILE,
  consent: PlaintextConsent = withoutConsent,
): Promise<CredentialLocation> {
  return exclusively(async () => {
    const fileBacked = isFileBacked(await readProfileRecord(name));
    const accessKey = account.profileOAuthAccess(name);
    const refreshKey = account.profileOAuthRefresh(name);
    const previousAccess = tryReadKeyring(accessKey);
    const previousRefresh = tryReadKeyring(refreshKey);
    const accessLocation = await persistSecret(
      accessKey,
      credential.accessToken,
      consent,
      fileBacked,
    );
    if (accessLocation.backend === "unsaved") {
      return accessLocation;
    }
    // Both tokens share one backend, so the file the access token landed in takes the refresh token
    // without a second keychain attempt or a second question.
    const refreshLocation =
      accessLocation.backend === "file"
        ? fileLocation(refreshKey)
        : await persistSecret(refreshKey, credential.refreshToken, consent, fileBacked);
    if (refreshLocation.backend === "unsaved") {
      // The new access token must not stay paired with the old refresh token and the old expiry.
      restoreKeyringEntry(accessKey, previousAccess);
      return refreshLocation;
    }
    const onFile = accessLocation.backend === "file" || refreshLocation.backend === "file";
    try {
      await writeOAuthRecord(name, url, credential, onFile);
    } catch (error) {
      // The keychain holds the new tokens, which no record would name, so the entries go back to
      // what the stored record pairs them with and the caller can revoke the grant.
      if (!onFile) {
        restoreKeyringEntry(accessKey, previousAccess);
        restoreKeyringEntry(refreshKey, previousRefresh);
      }
      throw error;
    }
    return onFile
      ? fileLocation(accessKey)
      : { backend: "keyring", service: KEYRING_SERVICE, account: accessKey };
  });
}

async function writeOAuthRecord(
  name: string,
  url: string,
  credential: OAuthCredential,
  onFile: boolean,
): Promise<void> {
  const accessKey = account.profileOAuthAccess(name);
  const refreshKey = account.profileOAuthRefresh(name);
  // Read after the consent prompt, which can wait on a human while another process writes the file.
  const file = await readProfilesFile();
  const existing = findRecord(file, name);
  // Drop any stale keyring entries so a recovered vault can't later shadow the file copies with
  // out-of-date secrets.
  if (onFile) {
    flagResidualIfUnconfirmed(existing, "oauth", [
      removeKeyringEntry(accessKey),
      removeKeyringEntry(refreshKey),
    ]);
  }

  const oauth: ProfileOAuth = {
    accessToken: onFile ? credential.accessToken : null,
    refreshToken: onFile ? credential.refreshToken : null,
    expiresAt: credential.expiresAt,
    clientId: credential.clientId,
  };
  // Switching a profile to OAuth clears any prior API key it held.
  flagResidualIfUnconfirmed(existing, "apiKey", [removeKeyringEntry(account.profileApiKey(name))]);
  // A failure recorded against the old credential says nothing of this one.
  const updated: ProfileRecord =
    existing === null
      ? { name, url, apiKey: null, oauth, worktree: null, lastProbe: null, lastFailure: null }
      : { ...existing, url, apiKey: null, oauth, lastFailure: null };
  await upsertRecord(file, name, updated);
}

export async function writeProbeResult(
  name: string,
  input: ProbeWriteInput,
): Promise<ProfileLastProbe | null> {
  return exclusively(async () => {
    const probe = ProfileLastProbe.parse({
      at: new Date().toISOString(),
      version: input.server.version,
      edition: input.server.edition,
      date: input.server.date,
      hash: input.server.hash,
      tokenFeatures: input.server.tokenFeatures,
      user: input.user,
    });
    const file = await readProfilesFile();
    const existing = findRecord(file, name);
    if (existing === null) {
      return null;
    }
    const profiles = file.profiles.map((entry) =>
      entry.name === name ? { ...entry, lastProbe: probe, lastFailure: null } : entry,
    );
    await writeProfilesFile({ ...file, profiles });
    return probe;
  });
}

export async function writeProfileWorktree(name: string, worktree: string | null): Promise<void> {
  await exclusively(async () => {
    const file = await readProfilesFile();
    const existing = findRecord(file, name);
    if (existing === null) {
      return;
    }
    await upsertRecord(file, name, { ...existing, worktree });
  });
}

interface ProbeFailureInput {
  kind: ProfileFailureKind;
  reason: string;
}

export async function writeProbeFailure(
  name: string,
  input: ProbeFailureInput,
): Promise<ProfileLastFailure | null> {
  return exclusively(async () => {
    // A reason quotes the failed request, whose URL can hold a password.
    const failure = ProfileLastFailure.parse({
      at: new Date().toISOString(),
      kind: input.kind,
      reason: maskUrlUserinfo(input.reason),
    });
    const file = await readProfilesFile();
    const existing = findRecord(file, name);
    if (existing === null) {
      return null;
    }
    const profiles = file.profiles.map((entry) =>
      entry.name === name ? { ...entry, lastFailure: failure } : entry,
    );
    await writeProfilesFile({ ...file, profiles });
    return failure;
  });
}

export async function clearProfile(name: string = DEFAULT_PROFILE): Promise<boolean> {
  return exclusively(async () => {
    const file = await readProfilesFile();
    const existing = findRecord(file, name);
    const removals = [
      removeKeyringEntry(account.profileApiKey(name)),
      removeKeyringEntry(account.profileOAuthAccess(name)),
      removeKeyringEntry(account.profileOAuthRefresh(name)),
    ];
    if (existing !== null) {
      flagResidualIfUnconfirmed(existing, existing.oauth !== null ? "oauth" : "apiKey", removals);
    }
    if (existing === null) {
      return false;
    }
    await writeProfilesFile({
      ...file,
      profiles: file.profiles.filter((entry) => entry.name !== name),
    });
    return true;
  });
}
