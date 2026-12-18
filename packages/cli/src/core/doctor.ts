import { z } from "zod";

import type { Credential } from "@metabase/client/auth/credential";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { createServerProfile } from "@metabase/client/version/profile";
import { describeVersion } from "@metabase/client/version/tag";

import type { ErrorCode } from "../runtime/coded-config-error";
import { grantedFeatures } from "./auth/server-summary";
import type { KeyringCall } from "./auth/storage";
import type { Verification, VerifyFailure, VerifySuccess } from "./auth/verify";
import type { ConfigSources, ResolvedConfig } from "./config";
import { ENV_API_KEY, ENV_DISABLE_KEYRING, ENV_PROFILE, ENV_URL } from "./env";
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
const TLS_FIX =
  "Set NODE_EXTRA_CA_CERTS to the CA bundle that signed the server's certificate, or use an http:// URL for a server without TLS.";
const REACH_FIX = "Check the URL, and that Metabase is running and reachable from here.";
const PROPERTIES_FIX =
  "Check Metabase's log, and that any proxy in front of it lets /api/session/properties through.";
const WORKTREE_FIX = "Use `main` or a worktree id from `mb worktree list`.";
const NO_WORKTREES_FIX = "Use `main`, or a Metabase that has worktrees.";
const KEYCHAIN_FIX = "Unlock or set up the OS keychain.";
const CONFIG_VALUE_FIX = "Correct the value or file the detail names.";
export const CONFIG_FAILED = "the config check failed";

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

export type ConfigLookup = ConfigFound | ConfigFailed;

// Where the credential in use is held: the flag or variable that supplied it, or the store that
// holds the saved profile's. `null` when no credential was found.
export type CredentialHolder = "flag" | "env" | "keychain" | "file" | null;

interface StorageFacts {
  keyring: KeyringCall;
  profilesFile: string;
  holder: CredentialHolder;
}

// What the server answered, its URL as it may be shown, and where the credential it was sent came
// from. The checks read `null` for a server not contacted because the config check failed.
export interface ServerContact {
  url: string;
  verification: Verification;
  credentialSource: ConfigSources["credential"];
}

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

// The lookup failed in a way that says nothing about the worktree.
interface WorktreeUnknown {
  kind: "unknown";
  id: number;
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
  | WorktreeUnknown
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

// A message as it may be shown: the password in a URL's userinfo, and its query and fragment, gone.
function withoutUrlSecrets(text: string): string {
  return maskUrlUserinfo(text).replace(URL_QUERY, "$1");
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
    return skipped("cli-version", withoutUrlSecrets(release.reason));
  }
  const detail = `${installed} is installed; the latest release is ${release.latest}`;
  return compareSemver(installed, release.latest) < 0
    ? warned("cli-version", detail, UPGRADE_FIX)
    : passed("cli-version", detail);
}

export function configCheck(lookup: ConfigLookup, login: string): DoctorCheck {
  if (lookup.kind === "failed") {
    // Logging in supplies a URL and a credential where none was found; it corrects no other value.
    const fix = lookup.code === "auth.not-logged-in" ? `Run ${login}.` : CONFIG_VALUE_FIX;
    return failed("config", withoutUrlSecrets(lookup.message), fix);
  }
  const { profile, credential, sources } = lookup.config;
  const parts = [
    `profile "${profile}" ${PROFILE_SOURCE[sources.profile]}`,
    `URL ${lookup.url} ${URL_SOURCE[sources.url]}`,
    `${CREDENTIAL_KIND[credential.kind]} ${CREDENTIAL_SOURCE[sources.credential]}`,
  ];
  return passed("config", parts.join(", "));
}

export function credentialStorageCheck(facts: StorageFacts, login: string): DoctorCheck {
  const { keyring, profilesFile, holder } = facts;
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
      return skipped("credential-storage", "no credential was found");
    }
  }
}

export function keychainCheck(call: KeyringCall): DoctorCheck {
  switch (call.kind) {
    case "reached": {
      return passed("keychain", "wrote, read and deleted a test entry");
    }
    case "disabled": {
      return skipped("keychain", `OS keychain disabled by ${ENV_DISABLE_KEYRING}`);
    }
    case "failed": {
      return failed("keychain", call.reason, KEYCHAIN_FIX);
    }
  }
}

// The server, not the credential, failed: only a 401 to the user read refuses the credential, and a
// failed properties read is reported only when the user read succeeded.
function serverFailed(failure: VerifyFailure): boolean {
  return failure.kind !== "auth" || failure.which === "server";
}

// The server answered the user read with a 401. Login reads MB_API_KEY first, and --api-key wins
// over what it saves, so logging in again replaces only a saved credential.
function credentialRejection(contact: ServerContact | null, login: string): DoctorCheck | null {
  if (contact === null || contact.verification.ok || serverFailed(contact.verification)) {
    return null;
  }
  const fixes: Readonly<Record<ConfigSources["credential"], string>> = {
    env: `Set ${ENV_API_KEY} to a key the server accepts.`,
    flag: "Pass a key the server accepts with --api-key.",
    stored: `Run ${login}.`,
  };
  const detail = withoutUrlSecrets(contact.verification.message);
  return failed("credential", detail, fixes[contact.credentialSource]);
}

// The verified reads, or why the checks that need them were not made.
export function verifiedOrReason(contact: ServerContact | null): VerifySuccess | string {
  if (contact === null) {
    return CONFIG_FAILED;
  }
  const { verification } = contact;
  if (verification.ok) {
    return verification;
  }
  return serverFailed(verification) ? "the server check failed" : "the credential check failed";
}

export function serverCheck(contact: ServerContact | null): DoctorCheck {
  if (contact === null) {
    return skipped("server", CONFIG_FAILED);
  }
  const { verification } = contact;
  if (verification.ok || !serverFailed(verification)) {
    return passed("server", `reached ${contact.url}`);
  }
  const message = withoutUrlSecrets(verification.message);
  if (verification.which === "server") {
    const detail = `reached ${contact.url}, but couldn't read its properties: ${message}`;
    return failed("server", detail, PROPERTIES_FIX);
  }
  const fix = verification.code === "network.tls" ? TLS_FIX : REACH_FIX;
  return failed("server", message, fix);
}

export function credentialCheck(contact: ServerContact | null, login: string): DoctorCheck {
  const rejection = credentialRejection(contact, login);
  if (rejection !== null) {
    return rejection;
  }
  if (contact !== null && !contact.verification.ok && contact.verification.which === "server") {
    return passed(
      "credential",
      "the server accepted it; its user can't be shown, because the server's properties couldn't be read",
    );
  }
  const verified = verifiedOrReason(contact);
  if (typeof verified === "string") {
    return skipped("credential", verified);
  }
  const role = verified.user.isAdmin ? "admin" : "not an admin";
  return passed("credential", `signed in as ${verified.user.name} (${role})`);
}

export function serverVersionCheck(contact: ServerContact | null): DoctorCheck {
  const verified = verifiedOrReason(contact);
  if (typeof verified === "string") {
    return skipped("server-version", verified);
  }
  const { version, skew } = createServerProfile(verified.server);
  const shown = describeVersion(version);
  const range = `v${KNOWN_RANGE.min} to v${KNOWN_RANGE.max}`;
  switch (skew) {
    case "supported": {
      return passed("server-version", `${shown} is in the range this CLI supports, ${range}`);
    }
    case "development": {
      return skipped("server-version", `${shown} has no release version to compare`);
    }
    case "older-than-known": {
      return warned(
        "server-version",
        `${shown} is older than this CLI supports, ${range}`,
        `Upgrade Metabase to v${KNOWN_RANGE.min} or later.`,
      );
    }
    case "newer-than-known": {
      return warned(
        "server-version",
        `${shown} is newer than this CLI supports, ${range}`,
        UPGRADE_FIX,
      );
    }
  }
}

export function premiumFeaturesCheck(contact: ServerContact | null): DoctorCheck {
  const verified = verifiedOrReason(contact);
  if (typeof verified === "string") {
    return skipped("premium-features", verified);
  }
  const granted = grantedFeatures(verified.server.tokenFeatures);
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
      const detail = `worktree ${lookup.id} isn't on the server: ${withoutUrlSecrets(lookup.message)}`;
      return failed("worktree", detail, WORKTREE_FIX);
    }
    case "unsupported": {
      return failed("worktree", withoutUrlSecrets(lookup.message), NO_WORKTREES_FIX);
    }
    case "unknown": {
      const detail = `couldn't look worktree ${lookup.id} up: ${withoutUrlSecrets(lookup.message)}`;
      return skipped("worktree", detail);
    }
    case "unchecked": {
      return skipped("worktree", lookup.reason);
    }
  }
}
