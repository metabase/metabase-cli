import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { CreatedApiKeyCompact } from "@metabase/client/domain/api-key";
import { parseJson } from "@metabase/client/json";

import packageJson from "../../packages/cli/package.json" with { type: "json" };
import { LoginResult } from "../../packages/cli/src/commands/auth/login";
import { DeleteResult } from "../../packages/cli/src/commands/delete-runtime";
import {
  type DoctorCheck,
  DoctorReport,
  premiumFeaturesCheck,
  type ServerOutcome,
  serverVersionCheck,
} from "../../packages/cli/src/core/doctor";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorMessage } from "./cli-error";
import { type RegistryFixture, startRegistryFixture } from "./registry-fixture";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { E2E_GROUPS } from "./seed/ids";
import { worktreeRefusal } from "./server-gate";

// The CLI runs on the `node` the harness finds on PATH, which need not be the one running this
// suite, so only the outcome is pinned.
const NODE_OK: DoctorCheck = { check: "node", status: "ok", detail: expect.any(String), fix: null };

const CLI_CURRENT: DoctorCheck = {
  check: "cli-version",
  status: "ok",
  detail: `${packageJson.version} is installed; the latest release is ${packageJson.version}`,
  fix: null,
};

const KEYCHAIN_SKIPPED: DoctorCheck = {
  check: "keychain",
  status: "skipped",
  detail: "OS keychain disabled by MB_CLI_DISABLE_KEYRING",
  fix: null,
};

const NO_WORKTREE: DoctorCheck = {
  check: "worktree",
  status: "skipped",
  detail: "no worktree is configured",
  fix: null,
};

const MISSING_WORKTREE_ID = 999_999;

function storageWarned(configHome: string): DoctorCheck {
  const profilesFile = join(configHome, "metabase-cli", "profiles.json");
  return {
    check: "credential-storage",
    status: "warn",
    detail: `OS keychain disabled by MB_CLI_DISABLE_KEYRING; credentials are saved as plaintext in ${profilesFile}`,
    fix: "Unset MB_CLI_DISABLE_KEYRING, then run `mb auth login`.",
  };
}

function skippedForConfig(check: DoctorCheck["check"]): DoctorCheck {
  return { check, status: "skipped", detail: "the config check failed", fix: null };
}

describe("doctor e2e", () => {
  let bootstrap: E2EBootstrap;
  let registry: RegistryFixture;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    bootstrap = await readBootstrap();
    registry = await startRegistryFixture({ latest: packageJson.version });
  });

  afterAll(async () => {
    await registry.close();
  });

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function makeIsolatedConfigHome(): Promise<string> {
    const dir = await mkTempConfigHome();
    tempDirs.push(dir);
    return dir;
  }

  function adminEnv(): Record<string, string> {
    return { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey };
  }

  // The admin key's user is minted by the bootstrap, so its name is read off a login.
  async function adminName(): Promise<string> {
    const login = await runCli({
      args: ["auth", "login", "--url", bootstrap.baseUrl, "--json"],
      configHome: await makeIsolatedConfigHome(),
      stdin: `${bootstrap.adminApiKey}\n`,
    });
    expect(login.exitCode, login.stderr).toBe(0);
    const { user } = parseJson(login.stdout, LoginResult);
    if (user === null) {
      throw new Error("expected the login to name its user");
    }
    return user.name;
  }

  // The checks up to the server's, for a server that MB_URL and MB_API_KEY name.
  function reachedChecks(configHome: string): DoctorCheck[] {
    return [
      NODE_OK,
      CLI_CURRENT,
      {
        check: "config",
        status: "ok",
        detail: `profile "default" (the default), URL ${bootstrap.baseUrl} from MB_URL, API key from MB_API_KEY`,
        fix: null,
      },
      storageWarned(configHome),
      KEYCHAIN_SKIPPED,
      { check: "server", status: "ok", detail: `reached ${bootstrap.baseUrl}`, fix: null },
    ];
  }

  // The checks up to the worktree's, for the admin key the bootstrap minted. The version and
  // premium-features checks read the server the bootstrap probed, as the doctor does.
  async function adminChecks(configHome: string): Promise<DoctorCheck[]> {
    const name = await adminName();
    const server: ServerOutcome = {
      kind: "verified",
      url: bootstrap.baseUrl,
      user: { id: 0, name, isAdmin: true },
      server: bootstrap.server,
    };
    return [
      ...reachedChecks(configHome),
      { check: "credential", status: "ok", detail: `signed in as ${name} (admin)`, fix: null },
      serverVersionCheck(server, "latest"),
      premiumFeaturesCheck(server),
    ];
  }

  it("exits 0 for a working setup, warning that a disabled keychain stores credentials as plaintext", async () => {
    const configHome = await makeIsolatedConfigHome();
    const expected = [...(await adminChecks(configHome)), NO_WORKTREE];

    const result = await runCli({
      args: ["doctor", "--json", "--registry", registry.url],
      configHome,
      env: adminEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).not.toContain(bootstrap.adminApiKey);
    expect(result.stderr).toBe("");
    expect(parseJson(result.stdout, DoctorReport)).toEqual(expected);
  });

  it("fails the config check with no profile, with `mb auth login` as the fix, and skips the server checks", async () => {
    const configHome = await makeIsolatedConfigHome();

    const result = await runCli({
      args: ["doctor", "--json", "--registry", registry.url],
      configHome,
    });

    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe("doctor: 1 check failed");
    expect(parseJson(result.stdout, DoctorReport)).toEqual([
      NODE_OK,
      CLI_CURRENT,
      {
        check: "config",
        status: "fail",
        detail:
          'Not authenticated for profile "default". Run `mb auth login`, set MB_URL/MB_API_KEY, or pass --url/--api-key.',
        fix: "Run `mb auth login`.",
      },
      storageWarned(configHome),
      KEYCHAIN_SKIPPED,
      skippedForConfig("server"),
      skippedForConfig("credential"),
      skippedForConfig("server-version"),
      skippedForConfig("premium-features"),
      skippedForConfig("worktree"),
    ]);
  });

  it("fails the credential check for a revoked API key and exits 1, printing no part of the key", async () => {
    const configHome = await makeIsolatedConfigHome();
    const body = JSON.stringify({ name: "doctor-revoked", group_id: E2E_GROUPS.ADMIN });
    const created = await runCli({
      args: ["api-key", "create", "--body", body, "--json"],
      configHome,
      env: adminEnv(),
    });
    expect(created.exitCode, created.stderr).toBe(0);
    const key = parseJson(created.stdout, CreatedApiKeyCompact);
    const deleted = await runCli({
      args: ["api-key", "delete", String(key.id), "--yes", "--json"],
      configHome,
      env: adminEnv(),
    });
    expect(deleted.exitCode, deleted.stderr).toBe(0);
    expect(parseJson(deleted.stdout, DeleteResult)).toEqual({
      id: key.id,
      deleted: true,
      aborted: false,
    });

    const result = await runCli({
      args: ["doctor", "--json", "--registry", registry.url],
      configHome,
      env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: key.unmasked_key },
    });

    expect(result.exitCode).toBe(1);
    expect(result.stdout).not.toContain(key.unmasked_key);
    expect(result.stderr).not.toContain(key.unmasked_key);
    expect(cliErrorMessage(result.stderr)).toBe("doctor: 1 check failed");
    const host = new URL(bootstrap.baseUrl).host;
    // The server's properties don't need the key, so the checks that read them still run.
    const rejected: ServerOutcome = {
      kind: "rejected",
      url: bootstrap.baseUrl,
      message: `Invalid or unauthorized API key (host: ${host}).`,
      credentialSource: "env",
      server: bootstrap.server,
    };
    expect(parseJson(result.stdout, DoctorReport)).toEqual([
      ...reachedChecks(configHome),
      {
        check: "credential",
        status: "fail",
        detail: rejected.message,
        fix: "Set MB_API_KEY to a key the server accepts.",
      },
      serverVersionCheck(rejected, "latest"),
      premiumFeaturesCheck(rejected),
      NO_WORKTREE,
    ]);
  });

  it("prints a line per check, then the fixes", async () => {
    const configHome = await makeIsolatedConfigHome();

    const result = await runCli({
      args: ["doctor", "--format", "text", "--registry", registry.url],
      configHome,
    });

    expect(result.exitCode).toBe(1);
    const [node, ...rest] = result.stdout.split("\n");
    expect(node?.startsWith("ok       node                Node ")).toBe(true);
    expect(rest).toEqual([
      `ok       cli-version         ${CLI_CURRENT.detail}`,
      'fail     config              Not authenticated for profile "default". Run `mb auth login`, set MB_URL/MB_API_KEY, or pass --url/--api-key.',
      `warn     credential-storage  ${storageWarned(configHome).detail}`,
      `skipped  keychain            ${KEYCHAIN_SKIPPED.detail}`,
      "skipped  server              the config check failed",
      "skipped  credential          the config check failed",
      "skipped  server-version      the config check failed",
      "skipped  premium-features    the config check failed",
      "skipped  worktree            the config check failed",
      "",
      "Fixes:",
      "  config              Run `mb auth login`.",
      "  credential-storage  Unset MB_CLI_DISABLE_KEYRING, then run `mb auth login`.",
    ]);
  });

  // A server older than worktrees ignores the name, and every later one lets an admin choose the main
  // app, so `main` passes on every server.
  it("asks the server for `main` and passes it for an admin", async () => {
    const configHome = await makeIsolatedConfigHome();
    const expected = await adminChecks(configHome);

    const result = await runCli({
      args: ["doctor", "--json", "--worktree", "main", "--registry", registry.url],
      configHome,
      env: adminEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, DoctorReport)).toEqual([
      ...expected,
      { check: "worktree", status: "ok", detail: "main", fix: null },
    ]);
  });

  // A server without worktrees, too old or without the license, is told apart by the properties the
  // server checks read, and the lookup isn't sent. One with them answers in its own words that it
  // has no such worktree, so only the start of that detail is the doctor's.
  it("fails the worktree check for a worktree id the server doesn't have, running the other server checks", async () => {
    const configHome = await makeIsolatedConfigHome();
    const expected = await adminChecks(configHome);

    const result = await runCli({
      args: [
        "doctor",
        "--json",
        "--worktree",
        String(MISSING_WORKTREE_ID),
        "--registry",
        registry.url,
      ],
      configHome,
      env: adminEnv(),
    });

    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe("doctor: 1 check failed");
    const report = parseJson(result.stdout, DoctorReport);
    expect(report.slice(0, -1)).toEqual(expected);
    const gap = worktreeRefusal();
    expect(report.at(-1)).toEqual(
      gap === null
        ? {
            check: "worktree",
            status: "fail",
            detail: expect.stringContaining(
              `worktree ${MISSING_WORKTREE_ID} isn't on the server: `,
            ),
            fix: "Use `main` or a worktree id from `mb worktree list`.",
          }
        : {
            check: "worktree",
            status: "fail",
            detail: gap.detail,
            fix: "Use a Metabase that has worktrees, or set no worktree in `--worktree`, `MB_WORKTREE_ID` or the profile.",
          },
    );
  });
});
