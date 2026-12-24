import { describe, expect, it } from "vitest";

import { KNOWN_RANGE } from "@metabase/client/version/known-range";

import { probeAt } from "./auth/temp-config-home";
import type { VerifyFailure } from "./auth/verify";
import type { ConfigSources } from "./config";
import {
  cliVersionCheck,
  type ConfigFound,
  configCheck,
  credentialCheck,
  credentialStorageCheck,
  keychainCheck,
  loginCommand,
  nodeCheck,
  premiumFeaturesCheck,
  serverCheck,
  type ServerOutcome,
  serverOutcome,
  serverVersionCheck,
  shownCheck,
  worktreeCheck,
} from "./doctor";

const URL = "https://mb.example.com";
const PROFILES_FILE = "/home/ada/.config/metabase-cli/profiles.json";
const LOGIN = loginCommand(null);

const TOKEN_FEATURES = { transforms: true, audit_app: true, sandboxes: false };
const REACHED = { kind: "reached" } as const;
const BROKEN = { kind: "failed", reason: "Platform secure storage failure" } as const;

function foundWith(credentialSource: ConfigSources["credential"]): ConfigFound {
  const config = {
    url: URL,
    credential: { kind: "apiKey", apiKey: "mb_secret" } as const,
    profile: "default",
    sources: { profile: "default", url: "stored", credential: credentialSource } as const,
    worktree: null,
  };
  return { kind: "found", config, url: URL };
}

function verified(major: number): ServerOutcome {
  const user = { id: 1, name: "Ada Lovelace", isAdmin: true };
  const server = probeAt(major, TOKEN_FEATURES);
  return serverOutcome(foundWith("stored"), { ok: true, user, server });
}

type Failure = Omit<VerifyFailure, "ok" | "server">;

function failedWith(
  failure: Failure,
  credentialSource: ConfigSources["credential"] = "stored",
): ServerOutcome {
  return serverOutcome(foundWith(credentialSource), { ok: false, server: null, ...failure });
}

const REVOKED_KEY: Failure = {
  which: "user",
  kind: "auth",
  code: "auth.rejected",
  status: 401,
  message: "Invalid or unauthorized API key (host: mb.example.com).",
};

const REACHED_SERVER = {
  check: "server",
  status: "ok",
  detail: "reached https://mb.example.com",
  fix: null,
};

const SUPPORTED_TAG = `v0.${KNOWN_RANGE.max}.0`;
const RANGE = `v${KNOWN_RANGE.min} to v${KNOWN_RANGE.max}`;

describe("doctor checks", () => {
  it("fails a Node version outside the engines range", () => {
    expect(nodeCheck("18.19.0", ">=20.6")).toEqual({
      check: "node",
      status: "fail",
      detail: "Node 18.19.0 doesn't satisfy >=20.6",
      fix: "Install a Node release that satisfies >=20.6.",
    });
  });

  it("passes a Node release candidate inside the engines range", () => {
    expect(nodeCheck("22.0.0-rc.1", ">=20.6")).toEqual({
      check: "node",
      status: "ok",
      detail: "Node 22.0.0-rc.1 satisfies >=20.6",
      fix: null,
    });
  });

  it("warns with `mb upgrade` when a newer release is on npm", () => {
    expect(cliVersionCheck("0.6.1", { kind: "found", latest: "0.6.2" })).toEqual({
      check: "cli-version",
      status: "warn",
      detail: "0.6.1 is installed; the latest release is 0.6.2",
      fix: "Run `mb upgrade`.",
    });
  });

  it("passes the latest release", () => {
    expect(cliVersionCheck("0.6.2", { kind: "found", latest: "0.6.2" })).toEqual({
      check: "cli-version",
      status: "ok",
      detail: "0.6.2 is installed; the latest release is 0.6.2",
      fix: null,
    });
  });

  it("skips the release check when the registry can't be reached, quoting no URL secret", () => {
    const reason =
      "could not reach npm registry: fetch failed for GET https://ada:hunter2@npm.example.com/-/package/x/dist-tags?token=t0k3n";
    expect(shownCheck(cliVersionCheck("0.6.2", { kind: "unknown", reason }))).toEqual({
      check: "cli-version",
      status: "skipped",
      detail:
        "could not reach npm registry: fetch failed for GET https://***@npm.example.com/-/package/x/dist-tags",
      fix: null,
    });
  });

  it("names where the profile, the URL and the credential each came from", () => {
    const config = {
      url: URL,
      credential: { kind: "apiKey", apiKey: "mb_secret" } as const,
      profile: "staging",
      sources: { profile: "env", url: "stored", credential: "flag" } as const,
      worktree: null,
    };
    expect(
      configCheck({ kind: "found", config, url: URL }, { keyring: REACHED, holder: "flag" }, LOGIN),
    ).toEqual({
      check: "config",
      status: "ok",
      detail:
        'profile "staging" from MB_PROFILE, URL https://mb.example.com from the saved profile, API key from --api-key',
      fix: null,
    });
  });

  it("fails the config check with the lookup's error and a login fix naming the chosen profile", () => {
    const message = 'Not authenticated for profile "staging". Run `mb auth login`.';
    const lookup = { kind: "failed", message, code: "auth.not-logged-in" } as const;
    expect(
      configCheck(lookup, { keyring: REACHED, holder: null }, loginCommand("staging")),
    ).toEqual({
      check: "config",
      status: "fail",
      detail: message,
      fix: "Run `mb auth login --profile staging`.",
    });
  });

  it("fixes a config check that failed on a saved credential the keychain holds at the keychain, not by logging in", () => {
    const message = 'Not authenticated for profile "staging". Run `mb auth login`.';
    const lookup = { kind: "failed", message, code: "auth.not-logged-in" } as const;
    expect(
      configCheck(lookup, { keyring: BROKEN, holder: "keychain" }, loginCommand("staging")),
    ).toEqual({
      check: "config",
      status: "fail",
      detail: message,
      fix: "Unlock or set up the OS keychain.",
    });
  });

  it("fails the config check on a value the lookup rejects with a fix to correct it, not to log in", () => {
    const message =
      'invalid MB_WORKTREE_ID: "abc" (expected main or a positive integer worktree id)';
    const lookup = { kind: "failed", message, code: "usage.invalid-value" } as const;
    expect(
      configCheck(lookup, { keyring: REACHED, holder: null }, loginCommand("staging")),
    ).toEqual({
      check: "config",
      status: "fail",
      detail: message,
      fix: "Correct the value or file the detail names.",
    });
  });

  it("strips a quoted URL's query and leaves the sentence after it", () => {
    const withQuery = "The saved login is for `https://mb.example.com/p?token=t0k3n`. More text";
    const withoutQuery = "The saved login is for `https://mb.example.com/p`. More text";
    const details = [withQuery, withoutQuery].map(
      (message) =>
        shownCheck(
          configCheck(
            { kind: "failed", message, code: "usage.invalid-value" },
            { keyring: REACHED, holder: null },
            LOGIN,
          ),
        ).detail,
    );
    expect(details).toEqual([withoutQuery, withoutQuery]);
  });

  it("warns that a disabled keychain saves credentials as plaintext", () => {
    const facts = {
      keyring: { kind: "disabled" },
      profilesFile: PROFILES_FILE,
      holder: "env",
    } as const;
    expect(credentialStorageCheck(facts, LOGIN)).toEqual({
      check: "credential-storage",
      status: "warn",
      detail: `OS keychain disabled by MB_CLI_DISABLE_KEYRING; credentials are saved as plaintext in ${PROFILES_FILE}`,
      fix: "Unset MB_CLI_DISABLE_KEYRING, then run `mb auth login`.",
    });
  });

  it("warns about a saved credential held as plaintext, naming the file", () => {
    const facts = {
      keyring: { kind: "reached" },
      profilesFile: PROFILES_FILE,
      holder: "file",
    } as const;
    expect(credentialStorageCheck(facts, LOGIN)).toEqual({
      check: "credential-storage",
      status: "warn",
      detail: `plaintext in ${PROFILES_FILE}`,
      fix: "Run `mb auth login` to save the credential in the OS keychain.",
    });
  });

  it("sends a plaintext credential to a keychain the keychain check found broken only after its fix", () => {
    const facts = {
      keyring: { kind: "failed", reason: "Platform secure storage failure" },
      profilesFile: PROFILES_FILE,
      holder: "file",
    } as const;
    expect(credentialStorageCheck(facts, LOGIN)).toEqual({
      check: "credential-storage",
      status: "warn",
      detail: `plaintext in ${PROFILES_FILE}`,
      fix: "Unlock or set up the OS keychain, then run `mb auth login` to save the credential in it.",
    });
  });

  it("skips the storage check for a credential from the environment", () => {
    const facts = {
      keyring: { kind: "reached" },
      profilesFile: PROFILES_FILE,
      holder: "env",
    } as const;
    expect(credentialStorageCheck(facts, LOGIN)).toEqual({
      check: "credential-storage",
      status: "skipped",
      detail: "the credential comes from MB_API_KEY, not storage",
      fix: null,
    });
  });

  it("skips the storage check when the config check failed", () => {
    const facts = {
      keyring: { kind: "reached" },
      profilesFile: PROFILES_FILE,
      holder: null,
    } as const;
    expect(credentialStorageCheck(facts, LOGIN)).toEqual({
      check: "credential-storage",
      status: "skipped",
      detail: "the config check failed",
      fix: null,
    });
  });

  it("fails the keychain check with the keychain's reason when the credential is in the keychain", () => {
    const broken = { kind: "failed", reason: "Platform secure storage failure" } as const;
    expect(keychainCheck(broken, "keychain")).toEqual({
      check: "keychain",
      status: "fail",
      detail: "Platform secure storage failure",
      fix: "Unlock or set up the OS keychain.",
    });
  });

  it("only warns about a broken keychain the credential in use isn't in", () => {
    const broken = { kind: "failed", reason: "Platform secure storage failure" } as const;
    expect(keychainCheck(broken, "env")).toEqual({
      check: "keychain",
      status: "warn",
      detail: "Platform secure storage failure",
      fix: "Unlock or set up the OS keychain.",
    });
  });

  it("quotes no URL secret from the keychain's reason", () => {
    const reason = "no secret service at http://ada:hunter2@bus.example.com/s?token=t0k3n";
    expect(shownCheck(keychainCheck({ kind: "failed", reason }, "keychain")).detail).toBe(
      "no secret service at http://***@bus.example.com/s",
    );
  });

  it("suggests NODE_EXTRA_CA_CERTS for a TLS failure and skips the checks that need the server", () => {
    const contact = failedWith({
      which: "user",
      kind: "network",
      code: "network.tls",
      message:
        "Could not reach Metabase: TLS error contacting mb.example.com (SELF_SIGNED_CERT_IN_CHAIN)",
    });
    expect([serverCheck(contact), credentialCheck(contact, LOGIN)]).toEqual([
      {
        check: "server",
        status: "fail",
        detail:
          "Could not reach Metabase: TLS error contacting mb.example.com (SELF_SIGNED_CERT_IN_CHAIN)",
        fix: "Set NODE_EXTRA_CA_CERTS to the CA bundle that signed the server's certificate, or use an http:// URL for a server without TLS.",
      },
      { check: "credential", status: "skipped", detail: "the server check failed", fix: null },
    ]);
  });

  it("fails only the credential check for a key the server refuses", () => {
    const revoked = failedWith(REVOKED_KEY);
    expect([
      serverCheck(revoked),
      credentialCheck(revoked, LOGIN),
      serverVersionCheck(revoked, "latest"),
    ]).toEqual([
      REACHED_SERVER,
      {
        check: "credential",
        status: "fail",
        detail: "Invalid or unauthorized API key (host: mb.example.com).",
        fix: "Run `mb auth login`.",
      },
      {
        check: "server-version",
        status: "skipped",
        detail: "the credential check failed",
        fix: null,
      },
    ]);
  });

  it("skips the server check, and fails the credential, for a key the client won't send", () => {
    const message =
      'Credential field "apiKey" has a character at index 6 (U+000A) that cannot be sent in an HTTP header. Header values cannot hold a line break inside them; a value pasted across two lines is the usual cause.';
    const unsendable = failedWith({
      which: "user",
      kind: "auth",
      code: "usage.invalid-value",
      message,
      unsent: "credential",
    });
    expect([
      serverCheck(unsendable),
      credentialCheck(unsendable, LOGIN),
      premiumFeaturesCheck(unsendable),
    ]).toEqual([
      {
        check: "server",
        status: "skipped",
        detail: "the credential can't be sent, so no request was made",
        fix: null,
      },
      { check: "credential", status: "fail", detail: message, fix: "Run `mb auth login`." },
      {
        check: "premium-features",
        status: "skipped",
        detail: "the credential check failed",
        fix: null,
      },
    ]);
  });

  it("fixes a refused key from MB_API_KEY or --api-key where it came from, not by logging in", () => {
    expect([
      credentialCheck(failedWith(REVOKED_KEY, "env"), LOGIN),
      credentialCheck(failedWith(REVOKED_KEY, "flag"), LOGIN),
    ]).toEqual([
      {
        check: "credential",
        status: "fail",
        detail: "Invalid or unauthorized API key (host: mb.example.com).",
        fix: "Set MB_API_KEY to a key the server accepts.",
      },
      {
        check: "credential",
        status: "fail",
        detail: "Invalid or unauthorized API key (host: mb.example.com).",
        fix: "Pass a key the server accepts with --api-key.",
      },
    ]);
  });

  it("fails the credential, not the server, for an OAuth grant a refresh couldn't renew", () => {
    const message =
      "OAuth token refresh failed (400): invalid_grant — run `mb auth login --profile default` to log in again";
    const outcome = failedWith({
      which: "user",
      kind: "server",
      code: "auth.not-logged-in",
      message,
    });
    expect([serverCheck(outcome), credentialCheck(outcome, LOGIN)]).toEqual([
      REACHED_SERVER,
      { check: "credential", status: "fail", detail: message, fix: "Run `mb auth login`." },
    ]);
  });

  it("warns about the version of a server too old to accept the key", () => {
    const tag = `v0.${KNOWN_RANGE.min - 1}.0`;
    const outcome = serverOutcome(foundWith("env"), {
      ok: false,
      server: probeAt(KNOWN_RANGE.min - 1, TOKEN_FEATURES),
      ...REVOKED_KEY,
    });
    expect([serverVersionCheck(outcome, "latest"), premiumFeaturesCheck(outcome)]).toEqual([
      {
        check: "server-version",
        status: "warn",
        detail: `Metabase ${tag} is older than this CLI supports (v${KNOWN_RANGE.min}+); a command relying on a newer feature may fail`,
        fix: `Upgrade Metabase to v${KNOWN_RANGE.min} or later.`,
      },
      { check: "premium-features", status: "ok", detail: "audit_app, transforms", fix: null },
    ]);
  });

  it("fails the server check, not the credential, when the user read answers other than 401", () => {
    const contact = failedWith({
      which: "user",
      kind: "server",
      code: "http.not-found",
      status: 404,
      message: "Not found: GET /api/user/current.",
    });
    expect([serverCheck(contact), credentialCheck(contact, LOGIN)]).toEqual([
      {
        check: "server",
        status: "fail",
        detail: "Not found: GET /api/user/current.",
        fix: "Check the URL, and that Metabase is running and reachable from here.",
      },
      { check: "credential", status: "skipped", detail: "the server check failed", fix: null },
    ]);
  });

  it("keeps the server's properties, and fixes the server check at Metabase, when only the user read fails other than with a 401", () => {
    const tag = `v0.${KNOWN_RANGE.min - 1}.0`;
    const outcome = serverOutcome(foundWith("stored"), {
      ok: false,
      which: "user",
      kind: "server",
      code: "http.not-found",
      status: 404,
      message: "Not found: GET /api/user/current.",
      server: probeAt(KNOWN_RANGE.min - 1, TOKEN_FEATURES),
    });
    expect([serverCheck(outcome), serverVersionCheck(outcome, "latest")]).toEqual([
      {
        check: "server",
        status: "fail",
        detail:
          "reached https://mb.example.com, but couldn't read the current user: Not found: GET /api/user/current.",
        fix: "Check Metabase's log, and that any proxy in front of it lets requests for the current user through.",
      },
      {
        check: "server-version",
        status: "warn",
        detail: `Metabase ${tag} is older than this CLI supports (v${KNOWN_RANGE.min}+); a command relying on a newer feature may fail`,
        fix: `Upgrade Metabase to v${KNOWN_RANGE.min} or later.`,
      },
    ]);
  });

  it("passes the credential and fails the server when only the properties read fails", () => {
    const contact = failedWith({
      which: "server",
      kind: "server",
      code: "http.server-error",
      status: 500,
      message: "Metabase returned 500.",
    });
    expect([serverCheck(contact), credentialCheck(contact, LOGIN)]).toEqual([
      {
        check: "server",
        status: "fail",
        detail:
          "reached https://mb.example.com, but couldn't read its properties: Metabase returned 500.",
        fix: "Check Metabase's log, and that any proxy in front of it lets /api/session/properties through.",
      },
      {
        check: "credential",
        status: "ok",
        detail:
          "the server accepted it; its user can't be shown, because the server's properties couldn't be read",
        fix: null,
      },
    ]);
  });

  it("names the user, whether they're an admin, the version and the granted premium features", () => {
    const contact = verified(KNOWN_RANGE.max);
    expect([
      credentialCheck(contact, LOGIN),
      serverVersionCheck(contact, "latest"),
      premiumFeaturesCheck(contact),
    ]).toEqual([
      {
        check: "credential",
        status: "ok",
        detail: "signed in as Ada Lovelace (admin)",
        fix: null,
      },
      {
        check: "server-version",
        status: "ok",
        detail: `${SUPPORTED_TAG} is in the range this CLI supports, ${RANGE}`,
        fix: null,
      },
      { check: "premium-features", status: "ok", detail: "audit_app, transforms", fix: null },
    ]);
  });

  it("warns about a server newer than the supported range, suggesting `mb upgrade` while a newer CLI is out", () => {
    const tag = `v0.${KNOWN_RANGE.max + 1}.0`;
    expect(serverVersionCheck(verified(KNOWN_RANGE.max + 1), "behind")).toEqual({
      check: "server-version",
      status: "warn",
      detail: `Metabase ${tag} is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}`,
      fix: "Run `mb upgrade` for a newer CLI.",
    });
  });

  it("doesn't suggest `mb upgrade` for a newer server when the CLI is the latest release", () => {
    expect(serverVersionCheck(verified(KNOWN_RANGE.max + 1), "latest").fix).toBe(
      "No newer CLI is released yet; run `mb upgrade` once one is.",
    );
  });

  it("fails a worktree the server doesn't have", () => {
    const lookup = { kind: "missing", id: 7, message: "There is no worktree 7." } as const;
    expect(worktreeCheck(lookup)).toEqual({
      check: "worktree",
      status: "fail",
      detail: "worktree 7 isn't on the server: There is no worktree 7.",
      fix: "Use `main` or a worktree id from `mb worktree list`.",
    });
  });

  it("fails a worktree on a server without worktrees, quoting its refusal, with no worktree list to look in", () => {
    const message = "This method needs worktrees, which this Metabase doesn't have.";
    expect(worktreeCheck({ kind: "unsupported", id: 7, message })).toEqual({
      check: "worktree",
      status: "fail",
      detail: message,
      fix: "Use a Metabase that has worktrees, or set no worktree in `--worktree`, `MB_WORKTREE_ID` or the profile.",
    });
  });

  it("skips a worktree whose lookup got no answer", () => {
    const lookup = {
      kind: "unknown",
      worktree: 7,
      message: "Could not reach Metabase: connection refused contacting mb.example.com",
    } as const;
    expect(worktreeCheck(lookup)).toEqual({
      check: "worktree",
      status: "skipped",
      detail:
        "couldn't look up worktree 7: Could not reach Metabase: connection refused contacting mb.example.com",
      fix: null,
    });
  });
});
