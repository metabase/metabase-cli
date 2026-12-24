import { z } from "zod";

import type { Credential } from "@metabase/client/auth/credential";
import type { WorktreeChoice } from "@metabase/client/http/transport";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { PROBE_PATH, type ServerInfo } from "@metabase/client/version/probe";
import { createServerProfile } from "@metabase/client/version/profile";
import { describeVersion } from "@metabase/client/version/tag";

import type { ErrorCode } from "../runtime/coded-config-error";
import type { ProbedUser } from "./auth/profile-record";
import { type CliRelease, grantedFeatures, skewVerdict } from "./auth/server-summary";
import type { KeyringCall } from "./auth/storage";
import type { Verification } from "./auth/verify";
import type { ConfigSources, ResolvedConfig } from "./config";
import { ENV_API_KEY, ENV_DISABLE_KEYRING, ENV_PROFILE, ENV_URL, ENV_WORKTREE_ID } from "./env";
import { compareSemver, satisfiesRange } from "./semver";
import { maskUrlUserinfo } from "./userinfo";

const DoctorCheckName = z.enum([
  "node",
  "cli-version",
  "config",
  "credential-storage",
  "keychain",
  "server",
  "credential",
  "server-version",
  "premium-features",
  "worktree",
]);
type DoctorCheckName = z.infer<typeof DoctorCheckName>;

// What each check is for, as the help text names it.
export const CHECK_PURPOSE: Readonly<Record<DoctorCheckName, string>> = {
  node: "the Node version satisfies the CLI's `engines`",
  "cli-version": "the CLI is the latest release on npm; skipped when the registry can't be reached",
  config: "a profile, a URL and a credential are found, and where each came from",
  "credential-storage":
    "the credential is in the OS keychain, or in the plaintext profiles file, which warns",
  keychain:
    "the OS keychain writes, reads and deletes a test entry no profile uses; it fails only when the credential in use is in the keychain, and warns otherwise",
  server: "the server answers",
  credential: "the server accepts the credential: its user, and whether they're an admin",
  "server-version": "the server is in the range this CLI supports",
  "premium-features": "what the server's license grants, for information",
  worktree: "a configured worktree exists on the server",
};

export const DoctorStatus = z.enum(["ok", "warn", "fail", "skipped"]);

// `fix` is set exactly when the check warned or failed.
export const DoctorCheck = z.object({
  check: DoctorCheckName,
  status: DoctorStatus,
  detail: z.string(),
  fix: z.string().nullable(),
});
export type DoctorCheck = z.infer<typeof DoctorCheck>;

export const DoctorReport = z.array(DoctorCheck);

const UPGRADE_FIX = "Run `mb upgrade`.";
const SERVER_FAILED = "the server check failed";
const TLS_FIX =
  "Set NODE_EXTRA_CA_CERTS to the CA bundle that signed the server's certificate, or use an http:// URL for a server without TLS.";
const REACH_FIX = "Check the URL, and that Metabase is running and reachable from here.";
const PROPERTIES_FIX = `Check Metabase's log, and that any proxy in front of it lets ${PROBE_PATH} through.`;
const USER_READ_FIX =
  "Check Metabase's log, and that any proxy in front of it lets requests for the current user through.";
const WORKTREE_FIX = "Use `main` or a worktree id from `mb worktree list`.";
// Every server answers a request that names no worktree, whoever makes it.
const UNSET_WORKTREE = `set no worktree in \`--worktree\`, \`${ENV_WORKTREE_ID}\` or the profile`;
const NO_WORKTREES_FIX = `Use a Metabase that has worktrees, or ${UNSET_WORKTREE}.`;
const ADMIN_ONLY_FIX = `Use an admin's credential, or ${UNSET_WORKTREE}.`;
const SERVER_LOG_FIX = "Check Metabase's log.";
const KEYCHAIN_FIX = "Unlock or set up the OS keychain.";
const UNSET_KEYRING_FIX = `Unset ${ENV_DISABLE_KEYRING}.`;
const CONFIG_VALUE_FIX = "Correct the value or file the detail names.";
export const CONFIG_FAILED = "the config check failed";
const CREDENTIAL_FAILED = "the credential check failed";
const CREDENTIAL_UNSENT = "the credential can't be sent, so no request was made";

interface ReleaseFound {
  kind: "found";
  latest: string;
}

// The registry could not be reached or did not answer with the package's dist-tags.
interface ReleaseUnknown {
  kind: "unknown";
  reason: string;
}

export type ReleaseLookup = ReleaseFound | ReleaseUnknown;

// `url` is the configured URL as it may be shown.
export interface ConfigFound {
  kind: "found";
  config: ResolvedConfig;
  url: string;
}

interface ConfigFailed {
  kind: "failed";
  message: string;
  code: ErrorCode;
}

// A refreshed OAuth token couldn't be saved in `directory`. The server has taken the old refresh
// token by then, so only a new login restores access.
interface ConfigUnsaved {
  kind: "unsaved";
  message: string;
  directory: string;
}

export type ConfigLookup = ConfigFound | ConfigFailed | ConfigUnsaved;

// The server refused the access token, and the token renewed in its place couldn't be saved.
// `server` is what its properties read answered, or `null`.
interface RenewalUnsaved extends ConfigUnsaved {
  url: string;
  server: ServerInfo | null;
}

// Where the credential in use is held: the flag or variable that supplied it, or the store that
// holds the saved profile's. `null` when the config check failed, unless it failed because the
// keychain holding the saved profile's secret is disabled or couldn't be read.
type CredentialHolder = "flag" | "env" | "keychain" | "file" | null;

// What the keychain check found, and where the credential in use is held.
export interface CredentialFacts {
  keyring: KeyringCall;
  holder: CredentialHolder;
}

interface StorageFacts extends CredentialFacts {
  profilesFile: string;
}

// The config check failed, so the server wasn't asked.
interface NotContacted {
  kind: "not-contacted";
}

// The user read failed for a reason other than the credential. `server` is what its properties read
// answered, or `null`.
interface Unreached {
  kind: "unreached";
  url: string;
  code: ErrorCode;
  message: string;
  server: ServerInfo | null;
}

// The server accepted the credential, but its properties couldn't be read.
interface PropertiesUnread {
  kind: "properties-unread";
  url: string;
  message: string;
}

// The server refused the credential. `server` is what its properties read answered, or `null`.
interface Rejected {
  kind: "rejected";
  url: string;
  message: string;
  credentialSource: ConfigSources["credential"];
  server: ServerInfo | null;
}

// The client refused to send the credential, so the server wasn't asked.
interface Unsendable {
  kind: "unsendable";
  message: string;
  credentialSource: ConfigSources["credential"];
}

interface Verified {
  kind: "verified";
  url: string;
  user: ProbedUser;
  server: ServerInfo;
}

// What the server answered, with its URL as it may be shown.
export type ServerOutcome =
  | NotContacted
  | Unreached
  | PropertiesUnread
  | Rejected
  | Unsendable
  | RenewalUnsaved
  | Verified;

// Why a check that needs the verified server wasn't made.
export const UNVERIFIED_REASON: Readonly<
  Record<Exclude<ServerOutcome["kind"], "verified">, string>
> = {
  "not-contacted": CONFIG_FAILED,
  unreached: SERVER_FAILED,
  "properties-unread": SERVER_FAILED,
  rejected: CREDENTIAL_FAILED,
  unsendable: CREDENTIAL_FAILED,
  unsaved: CREDENTIAL_FAILED,
};

interface WorktreeNone {
  kind: "none";
}

interface WorktreeMain {
  kind: "main";
}

interface WorktreeFound {
  kind: "found";
  id: number;
  branch: string;
}

// The server has no such worktree (`missing`), or no worktrees at all (`unsupported`).
interface WorktreeMissing {
  kind: "missing" | "unsupported";
  id: number;
  message: string;
}

// The server refused to let the credential choose a worktree.
interface WorktreeForbidden {
  kind: "forbidden";
  message: string;
}

// The server answered the lookup with another error or with a body the client can't read
// (`failed`), or the lookup failed without an answer (`unknown`).
interface WorktreeUnanswered {
  kind: "failed" | "unknown";
  worktree: WorktreeChoice;
  message: string;
}

// Not looked up, because an earlier check did not pass; `reason` says which.
interface WorktreeUnchecked {
  kind: "unchecked";
  reason: string;
}

export type WorktreeLookup =
  | WorktreeNone
  | WorktreeMain
  | WorktreeFound
  | WorktreeMissing
  | WorktreeForbidden
  | WorktreeUnanswered
  | WorktreeUnchecked;

const PROFILE_SOURCE: Readonly<Record<ConfigSources["profile"], string>> = {
  flag: "from --profile",
  env: `from ${ENV_PROFILE}`,
  default: "(the default)",
};

const URL_SOURCE: Readonly<Record<ConfigSources["url"], string>> = {
  flag: "from --url",
  env: `from ${ENV_URL}`,
  stored: "from the saved profile",
};

const CREDENTIAL_SOURCE: Readonly<Record<ConfigSources["credential"], string>> = {
  flag: "from --api-key",
  env: `from ${ENV_API_KEY}`,
  stored: "from the saved profile",
};

const CREDENTIAL_KIND: Readonly<Record<Credential["kind"], string>> = {
  apiKey: "API key",
  oauth: "OAuth login",
};

// A URL quoted in a message, split at its query or fragment, either of which may hold a token. The
// match ends before a quote or a backtick, and before punctuation that ends the sentence.
const URL_QUERY = /(\/\/[^\s"`?#]*)[?#][^\s"`]*?(?=[.,;:)]*(?:[\s"`]|$))/g;

// A check as it may be shown: the password in a URL's userinfo, and its query and fragment, gone.
export function shownCheck(check: DoctorCheck): DoctorCheck {
  return { ...check, detail: maskUrlUserinfo(check.detail).replace(URL_QUERY, "$1") };
}

function passed(check: DoctorCheckName, detail: string): DoctorCheck {
  return { check, status: "ok", detail, fix: null };
}

function warned(check: DoctorCheckName, detail: string, fix: string): DoctorCheck {
  return { check, status: "warn", detail, fix };
}

function failed(check: DoctorCheckName, detail: string, fix: string): DoctorCheck {
  return { check, status: "fail", detail, fix };
}

function skipped(check: DoctorCheckName, detail: string): DoctorCheck {
  return { check, status: "skipped", detail, fix: null };
}

// The login command, in backticks, for the profile --profile or MB_PROFILE chose, or for the
// default one when `profile` is `null`.
export function loginCommand(profile: string | null): string {
  return profile === null ? "`mb auth login`" : `\`mb auth login --profile ${profile}\``;
}

export function nodeCheck(version: string, range: string): DoctorCheck {
  if (satisfiesRange(version, range)) {
    return passed("node", `Node ${version} satisfies ${range}`);
  }
  return failed(
    "node",
    `Node ${version} doesn't satisfy ${range}`,
    `Install a Node release that satisfies ${range}.`,
  );
}

export function cliVersionCheck(installed: string, release: ReleaseLookup): DoctorCheck {
  if (release.kind === "unknown") {
    return skipped("cli-version", release.reason);
  }
  const detail = `${installed} is installed; the latest release is ${release.latest}`;
  return cliRelease(installed, release) === "behind"
    ? warned("cli-version", detail, UPGRADE_FIX)
    : passed("cli-version", detail);
}

// Where this CLI stands against the latest release on npm.
export function cliRelease(installed: string, release: ReleaseLookup): CliRelease {
  if (release.kind === "unknown") {
    return "unknown";
  }
  return compareSemver(installed, release.latest) < 0 ? "behind" : "latest";
}

export function configCheck(
  lookup: ConfigLookup,
  facts: CredentialFacts,
  login: string,
): DoctorCheck {
  if (lookup.kind === "failed") {
    return failed("config", lookup.message, configFix(lookup.code, facts, login));
  }
  if (lookup.kind === "unsaved") {
    return failed("config", lookup.message, unsavedFix(lookup, login));
  }
  const { profile, credential, sources } = lookup.config;
  const parts = [
    `profile "${profile}" ${PROFILE_SOURCE[sources.profile]}`,
    `URL ${lookup.url} ${URL_SOURCE[sources.url]}`,
    `${CREDENTIAL_KIND[credential.kind]} ${CREDENTIAL_SOURCE[sources.credential]}`,
  ];
  return passed("config", parts.join(", "));
}

function unsavedFix(unsaved: ConfigUnsaved, login: string): string {
  return `Make ${unsaved.directory} writable, then run ${login}.`;
}

// Logging in supplies a URL and a credential where none was found; it corrects no other value, and
// can't help a saved credential the keychain holds but won't give up.
function configFix(code: ErrorCode, facts: CredentialFacts, login: string): string {
  if (facts.holder === "keychain") {
    return facts.keyring.kind === "disabled" ? UNSET_KEYRING_FIX : KEYCHAIN_FIX;
  }
  return code === "auth.not-logged-in" ? `Run ${login}.` : CONFIG_VALUE_FIX;
}

export function credentialStorageCheck(facts: StorageFacts, login: string): DoctorCheck {
  const { keyring, profilesFile, holder } = facts;
  if (keyring.kind === "disabled" && holder === "keychain") {
    return warned(
      "credential-storage",
      `the saved credential is in the OS keychain, which ${ENV_DISABLE_KEYRING} disables`,
      UNSET_KEYRING_FIX,
    );
  }
  if (keyring.kind === "disabled") {
    return warned(
      "credential-storage",
      `OS keychain disabled by ${ENV_DISABLE_KEYRING}; credentials are saved as plaintext in ${profilesFile}`,
      `Unset ${ENV_DISABLE_KEYRING}, then run ${login}.`,
    );
  }
  switch (holder) {
    case "keychain": {
      return passed("credential-storage", "OS keychain");
    }
    case "file": {
      return warned(
        "credential-storage",
        `plaintext in ${profilesFile}`,
        keyring.kind === "failed"
          ? `Unlock or set up the OS keychain, then run ${login} to save the credential in it.`
          : `Run ${login} to save the credential in the OS keychain.`,
      );
    }
    case "flag": {
      return skipped("credential-storage", "the credential comes from --api-key, not storage");
    }
    case "env": {
      return skipped("credential-storage", `the credential comes from ${ENV_API_KEY}, not storage`);
    }
    case null: {
      return skipped("credential-storage", CONFIG_FAILED);
    }
  }
}

// The keychain wrote, read and deleted the test entry, but refused the saved credential's own.
export function entryRefused(reason: string): KeyringCall {
  return { kind: "failed", reason: `couldn't read the saved credential: ${reason}` };
}

export function keychainCheck(call: KeyringCall, holder: CredentialHolder): DoctorCheck {
  switch (call.kind) {
    case "reached": {
      return passed("keychain", "wrote, read and deleted a test entry");
    }
    case "disabled": {
      return skipped("keychain", `OS keychain disabled by ${ENV_DISABLE_KEYRING}`);
    }
    case "failed": {
      return holder === "keychain"
        ? failed("keychain", call.reason, KEYCHAIN_FIX)
        : warned("keychain", call.reason, KEYCHAIN_FIX);
    }
  }
}

// A credential the client won't send fails before any request. Otherwise only a 401 to the user
// read refuses the credential, or a refresh that couldn't renew an OAuth grant, which ends as
// `auth.not-logged-in`. A failed properties read counts only once the user read succeeded.
export function serverOutcome(found: ConfigFound, verification: Verification): ServerOutcome {
  const { url } = found;
  if (verification.ok) {
    return { kind: "verified", url, user: verification.user, server: verification.server };
  }
  const { message } = verification;
  const credentialSource = found.config.sources.credential;
  if (verification.unsent === "credential") {
    return { kind: "unsendable", message, credentialSource };
  }
  if (verification.which === "server") {
    return { kind: "properties-unread", url, message };
  }
  if (verification.kind === "auth" || verification.code === "auth.not-logged-in") {
    return { kind: "rejected", url, message, credentialSource, server: verification.server };
  }
  return { kind: "unreached", url, code: verification.code, message, server: verification.server };
}

// A key from --api-key or MB_API_KEY wins over the saved credential, so logging in again replaces
// only a saved one.
function credentialFix(source: ConfigSources["credential"], login: string): string {
  const fixes: Readonly<Record<ConfigSources["credential"], string>> = {
    env: `Set ${ENV_API_KEY} to a key the server accepts.`,
    flag: "Pass a key the server accepts with --api-key.",
    stored: `Run ${login}.`,
  };
  return fixes[source];
}

// The server's properties, or why the checks that read them weren't made.
function serverInfoOrReason(outcome: ServerOutcome): ServerInfo | string {
  switch (outcome.kind) {
    case "verified": {
      return outcome.server;
    }
    case "rejected":
    case "unsaved":
    case "unreached": {
      return outcome.server ?? UNVERIFIED_REASON[outcome.kind];
    }
    case "not-contacted":
    case "properties-unread":
    case "unsendable": {
      return UNVERIFIED_REASON[outcome.kind];
    }
  }
}

export function serverCheck(outcome: ServerOutcome): DoctorCheck {
  switch (outcome.kind) {
    case "not-contacted": {
      return skipped("server", CONFIG_FAILED);
    }
    case "unsendable": {
      return skipped("server", CREDENTIAL_UNSENT);
    }
    case "unreached": {
      return unreachedCheck(outcome);
    }
    case "properties-unread": {
      const detail = `reached ${outcome.url}, but couldn't read its properties: ${outcome.message}`;
      return failed("server", detail, PROPERTIES_FIX);
    }
    case "rejected":
    case "unsaved":
    case "verified": {
      return passed("server", `reached ${outcome.url}`);
    }
  }
}

// A server that answered its properties is reachable, so its user read failed at Metabase or at a
// proxy in front of it.
function unreachedCheck(outcome: Unreached): DoctorCheck {
  if (outcome.server !== null) {
    const detail = `reached ${outcome.url}, but couldn't read the current user: ${outcome.message}`;
    return failed("server", detail, USER_READ_FIX);
  }
  const fix = outcome.code === "network.tls" ? TLS_FIX : REACH_FIX;
  return failed("server", outcome.message, fix);
}

export function credentialCheck(outcome: ServerOutcome, login: string): DoctorCheck {
  switch (outcome.kind) {
    case "not-contacted":
    case "unreached": {
      return skipped("credential", UNVERIFIED_REASON[outcome.kind]);
    }
    case "properties-unread": {
      return passed(
        "credential",
        "the server accepted it; its user can't be shown, because the server's properties couldn't be read",
      );
    }
    case "rejected":
    case "unsendable": {
      return failed("credential", outcome.message, credentialFix(outcome.credentialSource, login));
    }
    case "unsaved": {
      return failed("credential", outcome.message, unsavedFix(outcome, login));
    }
    case "verified": {
      const role = outcome.user.isAdmin ? "admin" : "not an admin";
      return passed("credential", `signed in as ${outcome.user.name} (${role})`);
    }
  }
}

export function serverVersionCheck(outcome: ServerOutcome, release: CliRelease): DoctorCheck {
  const server = serverInfoOrReason(outcome);
  if (typeof server === "string") {
    return skipped("server-version", server);
  }
  const profile = createServerProfile(server);
  const verdict = skewVerdict(profile, release);
  if (verdict !== null) {
    return warned("server-version", verdict.problem, verdict.remedy);
  }
  const shown = describeVersion(profile.version);
  if (profile.skew === "development") {
    return skipped("server-version", `${shown} has no release version to compare`);
  }
  const range = `v${KNOWN_RANGE.min} to v${KNOWN_RANGE.max}`;
  return passed("server-version", `${shown} is in the range this CLI supports, ${range}`);
}

export function premiumFeaturesCheck(outcome: ServerOutcome): DoctorCheck {
  const server = serverInfoOrReason(outcome);
  if (typeof server === "string") {
    return skipped("premium-features", server);
  }
  const granted = grantedFeatures(server.tokenFeatures);
  return passed("premium-features", granted.length === 0 ? "none" : granted.join(", "));
}

export function worktreeCheck(lookup: WorktreeLookup): DoctorCheck {
  switch (lookup.kind) {
    case "none": {
      return skipped("worktree", "no worktree is configured");
    }
    case "main": {
      return passed("worktree", "main");
    }
    case "found": {
      return passed("worktree", `worktree ${lookup.id} (branch ${lookup.branch})`);
    }
    case "missing": {
      const detail = `worktree ${lookup.id} isn't on the server: ${lookup.message}`;
      return failed("worktree", detail, WORKTREE_FIX);
    }
    case "unsupported": {
      return failed("worktree", lookup.message, NO_WORKTREES_FIX);
    }
    case "forbidden": {
      return failed("worktree", lookup.message, ADMIN_ONLY_FIX);
    }
    case "failed": {
      return failed("worktree", unansweredDetail(lookup), SERVER_LOG_FIX);
    }
    case "unknown": {
      return skipped("worktree", unansweredDetail(lookup));
    }
    case "unchecked": {
      return skipped("worktree", lookup.reason);
    }
  }
}

function unansweredDetail(lookup: WorktreeUnanswered): string {
  const name = lookup.worktree === "main" ? "main" : `worktree ${lookup.worktree}`;
  return `couldn't look up ${name}: ${lookup.message}`;
}
