import { chmodSync, readFileSync } from "node:fs";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OAuthCredential } from "@metabase/client/auth/credential";
import { ConfigError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";
import { pollUntil } from "@metabase/client/poll";
import {
  jsonResponse,
  probeResponse,
  routeMissingResponse,
} from "@metabase/client/testing/fetch-capture";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import type { ServerInfo } from "@metabase/client/version/probe";
import { createServerProfile } from "@metabase/client/version/profile";

interface Hoisted {
  refreshError: Error | null;
  store: Map<string, string>;
  controls: { broken: boolean };
  refusedAccounts: Set<string>;
}

const hoisted = vi.hoisted<Hoisted>(() => ({
  refreshError: null,
  store: new Map<string, string>(),
  controls: { broken: false },
  refusedAccounts: new Set<string>(),
}));

// A keychain may refuse one entry and serve the rest, as one does whose entry has its own access rule.
vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../core/auth/keyring-mock");
  const { Entry } = createKeyringMockModule(hoisted);
  return {
    Entry: class extends Entry {
      override getPassword(): string | null {
        if (hoisted.refusedAccounts.has(this.account)) {
          throw new Error(ENTRY_REFUSED);
        }
        return super.getPassword();
      }
    },
  };
});

vi.mock("@metabase/client/auth/oauth-session", () => ({
  refreshOAuthCredential: async (
    _url: string,
    credential: OAuthCredential,
  ): Promise<OAuthCredential> => {
    if (hoisted.refreshError !== null) {
      throw hoisted.refreshError;
    }
    return {
      ...credential,
      accessToken: "refreshed-access",
      expiresAt: "2099-01-01T00:00:00.000Z",
    };
  },
}));

import packageJson from "../../package.json" with { type: "json" };
import {
  account,
  profilesFilePath,
  readProfileCredential,
  writeOAuthProfile,
  writeProfile,
} from "../core/auth/storage";
import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../core/auth/temp-config-home";
import { type DoctorCheck, DoctorReport } from "../core/doctor";
import { configDir } from "../core/paths";
import { getMetabaseAugment } from "../runtime/command-augment";
import { featureMention } from "../runtime/command-help";
import doctorCommand from "./doctor";

const URL_BASE = "https://mb.example.com";
const REGISTRY = "https://registry.example.com";
const WORKTREE_ID = 7;
const WORKTREE_PATH = `/api/ee/remote-sync/worktree/${WORKTREE_ID}`;
const WORKTREE_HEADER = "x-metabase-worktree-id";
const USER_PATH = "/api/user/current";
const MAIN_HEADER_VALUE = "0";
const ADMIN_ONLY = "Only admins can choose a worktree.";
const ADMIN_ONLY_FIX =
  "Use an admin's credential, or set no worktree in `--worktree`, `MB_WORKTREE_ID` or the profile.";
const ENTRY_REFUSED = "User interaction is not allowed.";
const EXPIRED_AT = "2000-01-01T00:00:00.000Z";
const READ_ONLY_DIR_MODE = 0o500;
const OWNER_DIR_MODE = 0o700;
// Long enough for a lookup that waits on the registry before it contacts the server to give up.
const CONCURRENCY_WAIT_MS = 1_000;
const POLL_INTERVAL_MS = 10;

const USER = { id: 1, email: "ada@example.com", common_name: "Ada Lovelace", is_superuser: true };
const LICENSED_66 = probeAt(66, { remote_sync: true });
const UNLICENSED_66 = probeAt(66, { remote_sync: false });
const WITHOUT_WORKTREES = probeAt(65, { remote_sync: true });
const OAUTH: OAuthCredential = {
  kind: "oauth",
  accessToken: "old-access",
  refreshToken: "old-refresh",
  expiresAt: "2099-01-01T00:00:00.000Z",
  clientId: "c1",
};

interface Sent {
  path: string;
  worktree: string | null;
}

type Answer = (url: URL, worktree: string | null) => Promise<Response> | Response;

// A Metabase at `server`, with the user read answered by `user`, and an npm registry whose latest
// release is the installed CLI.
function metabase(server: ServerInfo, user: () => Response = () => jsonResponse(USER)): Answer {
  return (url) => {
    if (url.origin === REGISTRY) {
      return jsonResponse({ latest: packageJson.version });
    }
    switch (url.pathname) {
      case USER_PATH: {
        return user();
      }
      case "/api/session/properties": {
        return probeResponse(createServerProfile(server));
      }
      case WORKTREE_PATH: {
        return jsonResponse({
          id: WORKTREE_ID,
          branch: "feature",
          is_default: false,
          creator: null,
          users: [],
        });
      }
      default: {
        return routeMissingResponse();
      }
    }
  };
}

// A Metabase that refuses the credential on every read, and an npm registry whose latest release is
// the installed CLI.
function refusingEveryRead(url: URL, worktree: string | null): Response | Promise<Response> {
  return url.origin === REGISTRY
    ? metabase(LICENSED_66)(url, worktree)
    : jsonResponse("Unauthenticated", 401);
}

function stubFetch(answer: Answer): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const worktree = request.headers.get(WORKTREE_HEADER);
    sent.push({ path: url.pathname, worktree });
    return answer(url, worktree);
  });
  return sent;
}

// What a server answers a request that chooses a worktree for a user who isn't an admin.
function adminOnlyResponse(): Response {
  return new Response(ADMIN_ONLY, { status: 403, headers: { "content-type": "text/plain" } });
}

function row(report: readonly DoctorCheck[], check: DoctorCheck["check"]): DoctorCheck | null {
  return report.find((entry) => entry.check === check) ?? null;
}

describe("doctor command", () => {
  let home: TempConfigHome;
  let stdout: string;
  let stderr: string;
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    home = setupTempConfigHome();
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
    stdout = "";
    stderr = "";
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
    vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      stdout += String(chunk);
      return true;
    });
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
    hoisted.refreshError = null;
    hoisted.store.clear();
    hoisted.controls.broken = false;
    hoisted.refusedAccounts.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    home.cleanup();
  });

  function useApiKeyFromEnv(): void {
    process.env["MB_URL"] = URL_BASE;
    process.env["MB_API_KEY"] = "mb_doctor_test_key";
  }

  async function runDoctor(...flags: string[]): Promise<DoctorCheck[]> {
    await runCommand(doctorCommand, { rawArgs: ["--json", "--registry", REGISTRY, ...flags] });
    return parseJson(stdout, DoctorReport);
  }

  it("asks the registry while it contacts the server", async () => {
    useApiKeyFromEnv();
    const serve = metabase(LICENSED_66);
    // The registry answers only once the server has been asked, and gives up after a while.
    const sent = stubFetch(async (url, worktree) => {
      if (url.origin === REGISTRY) {
        const userAsked = async () => sent.some((request) => request.path === USER_PATH);
        await pollUntil(userAsked, (asked) => asked, {
          intervalMs: POLL_INTERVAL_MS,
          timeoutMs: CONCURRENCY_WAIT_MS,
        });
      }
      return serve(url, worktree);
    });

    expect(row(await runDoctor(), "cli-version")).toEqual({
      check: "cli-version",
      status: "ok",
      detail: `${packageJson.version} is installed; the latest release is ${packageJson.version}`,
      fix: null,
    });
  });

  it("reports the release as unknown for a --registry that doesn't parse, quoting none of it", async () => {
    useApiKeyFromEnv();
    stubFetch(metabase(LICENSED_66));

    await runCommand(doctorCommand, {
      rawArgs: ["--json", "--registry", "http://ada:hun/ter two@reg.example.invalid"],
    });

    expect(row(parseJson(stdout, DoctorReport), "cli-version")).toEqual({
      check: "cli-version",
      status: "skipped",
      detail:
        "npm registry URL is not valid: an `@` follows its host, as when a password holds an unencoded `/`, `?` or `#`.",
      fix: null,
    });
    for (const part of ["hun", "ter two"]) {
      expect(stdout + stderr).not.toContain(part);
    }
  });

  it("shows no part of a configured URL's password that reads as a port", async () => {
    process.env["MB_URL"] = "http://ada:12?ss@h.example";
    process.env["MB_API_KEY"] = "mb_doctor_test_key";
    stubFetch(metabase(LICENSED_66));

    const report = await runDoctor();

    expect([row(report, "config"), row(report, "server")]).toEqual([
      {
        check: "config",
        status: "ok",
        detail:
          'profile "default" (the default), URL http://***@h.example from MB_URL, API key from MB_API_KEY',
        fix: null,
      },
      { check: "server", status: "ok", detail: "reached http://***@h.example", fix: null },
    ]);
  });

  it("quotes no URL secret the server's answer holds", async () => {
    useApiKeyFromEnv();
    const message = "Sign in at https://ada:hunter2@sso.example.com/cb?token=t0k3n first.";
    stubFetch(metabase(LICENSED_66, () => jsonResponse({ message }, 500)));

    expect(row(await runDoctor(), "server")).toEqual({
      check: "server",
      status: "fail",
      detail: `reached ${URL_BASE}, but couldn't read the current user: Sign in at https://***@sso.example.com/cb first.`,
      fix: "Check Metabase's log, and that any proxy in front of it lets requests for the current user through.",
    });
  });

  it("fixes a refreshed OAuth token the OS won't let it save by making the directory writable and logging in", async () => {
    await writeOAuthProfile(URL_BASE, { ...OAUTH, expiresAt: EXPIRED_AT });
    const sent = stubFetch(metabase(LICENSED_66));
    chmodSync(configDir(), READ_ONLY_DIR_MODE);
    try {
      const report = await runDoctor();
      expect([row(report, "config"), process.exitCode]).toEqual([
        {
          check: "config",
          status: "fail",
          detail: `EACCES: permission denied, open '${profilesFilePath()}.${process.pid}.tmp'`,
          fix: `Make ${configDir()} writable, then run \`mb auth login\`.`,
        },
        1,
      ]);
      expect(sent.filter((request) => request.path.startsWith("/api/"))).toEqual([]);
    } finally {
      chmodSync(configDir(), OWNER_DIR_MODE);
    }
  });

  // A server may refuse the token on its properties read too, and then no server properties are known.
  it.each([
    ["the user read", metabase(LICENSED_66, () => jsonResponse("Unauthenticated", 401))],
    ["every read", refusingEveryRead],
  ])(
    "fails the credential check for a token refused on %s whose renewal the OS won't let it save, and fixes it by making the directory writable and logging in",
    async (_reads, answer) => {
      await writeOAuthProfile(URL_BASE, OAUTH);
      stubFetch(answer);
      chmodSync(configDir(), READ_ONLY_DIR_MODE);
      try {
        const report = await runDoctor();
        expect([row(report, "server"), row(report, "credential"), process.exitCode]).toEqual([
          { check: "server", status: "ok", detail: `reached ${URL_BASE}`, fix: null },
          {
            check: "credential",
            status: "fail",
            detail: `EACCES: permission denied, open '${profilesFilePath()}.${process.pid}.tmp'`,
            fix: `Make ${configDir()} writable, then run \`mb auth login\`.`,
          },
          1,
        ]);
      } finally {
        chmodSync(configDir(), OWNER_DIR_MODE);
      }
    },
  );

  it("saves the OAuth token it refreshes, as its help says", async () => {
    await writeOAuthProfile(URL_BASE, { ...OAUTH, expiresAt: EXPIRED_AT });
    stubFetch(metabase(LICENSED_66));

    await runDoctor();

    expect((await readProfileCredential())?.credential).toEqual({
      ...OAUTH,
      accessToken: "refreshed-access",
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
    expect(getMetabaseAugment(doctorCommand)?.details).toContain(
      "It changes nothing, except to save a refreshed OAuth token, as any command does.",
    );
  });

  it("fails the keychain check, and fixes the config check there, for a saved key in a keychain that can't be read", async () => {
    delete process.env["MB_CLI_DISABLE_KEYRING"];
    await writeProfile({ url: URL_BASE, apiKey: "mb_doctor_test_key" });
    hoisted.controls.broken = true;
    stubFetch(metabase(LICENSED_66));

    const report = await runDoctor();

    expect([
      row(report, "config"),
      row(report, "credential-storage"),
      row(report, "keychain"),
    ]).toEqual([
      {
        check: "config",
        status: "fail",
        detail:
          'Not authenticated for profile "default". Run `mb auth login`, set MB_URL/MB_API_KEY, or pass --url/--api-key.',
        fix: "Unlock or set up the OS keychain.",
      },
      { check: "credential-storage", status: "ok", detail: "OS keychain", fix: null },
      {
        check: "keychain",
        status: "fail",
        detail: "keyring unavailable",
        fix: "Unlock or set up the OS keychain.",
      },
    ]);
  });

  it("keeps the login fix for a saved key the keychain reads but doesn't hold", async () => {
    delete process.env["MB_CLI_DISABLE_KEYRING"];
    await writeProfile({ url: URL_BASE, apiKey: "mb_doctor_test_key" });
    hoisted.store.clear();
    stubFetch(metabase(LICENSED_66));

    const report = await runDoctor();

    expect([row(report, "config")?.fix, row(report, "credential-storage")]).toEqual([
      "Run `mb auth login`.",
      {
        check: "credential-storage",
        status: "skipped",
        detail: "the config check failed",
        fix: null,
      },
    ]);
  });

  it("fails the credential, not the server, for an OAuth grant the server no longer renews", async () => {
    await writeOAuthProfile(URL_BASE, OAUTH);
    hoisted.refreshError = new ConfigError("OAuth token refresh failed (400): invalid_grant");
    stubFetch(metabase(LICENSED_66, () => jsonResponse("Unauthenticated", 401)));

    const report = await runDoctor();

    expect([row(report, "server"), row(report, "credential")]).toEqual([
      { check: "server", status: "ok", detail: `reached ${URL_BASE}`, fix: null },
      {
        check: "credential",
        status: "fail",
        detail:
          "OAuth token refresh failed (400): invalid_grant — run `mb auth login --profile default` to log in again",
        fix: "Run `mb auth login`.",
      },
    ]);
  });

  it("skips the server check, and fails the credential, for a key with a line break inside it, sending nothing and quoting none of it", async () => {
    process.env["MB_URL"] = URL_BASE;
    process.env["MB_API_KEY"] = "mb_doctor_head\ndoctor_tail";
    const sent = stubFetch(metabase(LICENSED_66));

    const report = await runDoctor();

    expect([
      row(report, "server"),
      row(report, "credential"),
      row(report, "server-version"),
      row(report, "premium-features"),
      process.exitCode,
    ]).toEqual([
      {
        check: "server",
        status: "skipped",
        detail: "the credential can't be sent, so no request was made",
        fix: null,
      },
      {
        check: "credential",
        status: "fail",
        detail:
          'Credential field "apiKey" has a character at index 14 (U+000A) that cannot be sent in an HTTP header. Header values cannot hold a line break inside them; a value pasted across two lines is the usual cause.',
        fix: "Set MB_API_KEY to a key the server accepts.",
      },
      {
        check: "server-version",
        status: "skipped",
        detail: "the credential check failed",
        fix: null,
      },
      {
        check: "premium-features",
        status: "skipped",
        detail: "the credential check failed",
        fix: null,
      },
      1,
    ]);
    expect(sent.filter((request) => request.path.startsWith("/api/"))).toEqual([]);
    for (const part of ["doctor_head", "doctor_tail"]) {
      expect(stdout + stderr).not.toContain(part);
    }
  });

  it("reports a worktree on a server without the remote_sync license as unsupported, without asking for it", async () => {
    useApiKeyFromEnv();
    // Such a server refuses every request that names a worktree, its properties read included.
    const serve = metabase(UNLICENSED_66);
    const sent = stubFetch((url, worktree) =>
      worktree === null
        ? serve(url, worktree)
        : jsonResponse(`There is no worktree ${worktree}.`, 400),
    );
    const report = await runDoctor("--worktree", String(WORKTREE_ID));

    expect(row(report, "worktree")).toEqual({
      check: "worktree",
      status: "fail",
      detail:
        "This operation requires the 'remote_sync' premium feature (not enabled on this server). A server without remote-sync worktrees ignores the worktree a request names and answers from the main app.",
      fix: "Use a Metabase that has worktrees, or set no worktree in `--worktree`, `MB_WORKTREE_ID` or the profile.",
    });
    expect(sent.filter((request) => request.worktree !== null)).toEqual([]);
  });

  it("looks a worktree up without saving the probe to the profile or printing a skew notice", async () => {
    await seedProbedProfile("default", probeAt(KNOWN_RANGE.max + 1), {
      url: URL_BASE,
      apiKey: "mb_doctor_test_key",
    });
    const saved = readFileSync(profilesFilePath(), "utf8");
    stubFetch(metabase(LICENSED_66));

    const report = await runDoctor("--worktree", String(WORKTREE_ID));

    expect([row(report, "worktree"), stderr, readFileSync(profilesFilePath(), "utf8")]).toEqual([
      {
        check: "worktree",
        status: "ok",
        detail: `worktree ${WORKTREE_ID} (branch feature)`,
        fix: null,
      },
      "",
      saved,
    ]);
  });

  it("sends the worktree id on its lookup, and no worktree on the checks before it", async () => {
    useApiKeyFromEnv();
    const sent = stubFetch(metabase(LICENSED_66));

    const report = await runDoctor("--worktree", String(WORKTREE_ID));

    expect([
      row(report, "worktree")?.status,
      sent.filter((request) => request.worktree !== null),
    ]).toEqual(["ok", [{ path: WORKTREE_PATH, worktree: String(WORKTREE_ID) }]]);
  });

  it("asks the server for `main`, naming it in the header", async () => {
    useApiKeyFromEnv();
    const sent = stubFetch(metabase(LICENSED_66));

    const report = await runDoctor("--worktree", "main");

    expect([row(report, "worktree"), sent.filter((request) => request.worktree !== null)]).toEqual([
      { check: "worktree", status: "ok", detail: "main", fix: null },
      [{ path: USER_PATH, worktree: MAIN_HEADER_VALUE }],
    ]);
  });

  it("passes `main` on a server without worktrees, which ignores the header", async () => {
    useApiKeyFromEnv();
    stubFetch(metabase(WITHOUT_WORKTREES));

    const report = await runDoctor("--worktree", "main");

    expect([row(report, "worktree"), process.exitCode]).toEqual([
      { check: "worktree", status: "ok", detail: "main", fix: null },
      undefined,
    ]);
  });

  it.each([String(WORKTREE_ID), "main"])(
    "fails the worktree check for %s when the server lets only an admin choose a worktree",
    async (choice) => {
      useApiKeyFromEnv();
      const serve = metabase(LICENSED_66);
      stubFetch((url, worktree) =>
        worktree === null ? serve(url, worktree) : adminOnlyResponse(),
      );

      const report = await runDoctor("--worktree", choice);

      expect([row(report, "worktree"), process.exitCode]).toEqual([
        { check: "worktree", status: "fail", detail: ADMIN_ONLY, fix: ADMIN_ONLY_FIX },
        1,
      ]);
    },
  );

  it("fails the worktree check when the server answers the lookup with an error", async () => {
    useApiKeyFromEnv();
    const serve = metabase(LICENSED_66);
    stubFetch((url, worktree) =>
      url.pathname === WORKTREE_PATH
        ? jsonResponse({ message: "boom" }, 500)
        : serve(url, worktree),
    );

    const report = await runDoctor("--worktree", String(WORKTREE_ID));

    expect([row(report, "worktree"), process.exitCode]).toEqual([
      {
        check: "worktree",
        status: "fail",
        detail: `couldn't look up worktree ${WORKTREE_ID}: boom`,
        fix: "Check Metabase's log.",
      },
      1,
    ]);
  });

  it("fails the worktree check when the server answers the lookup with JSON it can't read", async () => {
    useApiKeyFromEnv();
    const serve = metabase(LICENSED_66);
    stubFetch((url, worktree) =>
      url.pathname === WORKTREE_PATH
        ? jsonResponse({
            id: "seven",
            branch: "feature",
            is_default: false,
            creator: null,
            users: [],
          })
        : serve(url, worktree),
    );

    const report = await runDoctor("--worktree", String(WORKTREE_ID));

    expect([row(report, "worktree"), process.exitCode]).toEqual([
      {
        check: "worktree",
        status: "fail",
        detail: `couldn't look up worktree ${WORKTREE_ID}: On Metabase v0.66.0 the response shape was unexpected:\n  id: Invalid input: expected number, received string`,
        fix: "Check Metabase's log.",
      },
      1,
    ]);
  });

  it("fixes a saved credential in a keychain MB_CLI_DISABLE_KEYRING disables by unsetting it, not by logging in", async () => {
    delete process.env["MB_CLI_DISABLE_KEYRING"];
    await writeProfile({ url: URL_BASE, apiKey: "mb_doctor_test_key" });
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
    stubFetch(metabase(LICENSED_66));

    const report = await runDoctor();

    expect([
      row(report, "config")?.fix,
      row(report, "credential-storage"),
      row(report, "keychain"),
    ]).toEqual([
      "Unset MB_CLI_DISABLE_KEYRING.",
      {
        check: "credential-storage",
        status: "warn",
        detail: "the saved credential is in the OS keychain, which MB_CLI_DISABLE_KEYRING disables",
        fix: "Unset MB_CLI_DISABLE_KEYRING.",
      },
      {
        check: "keychain",
        status: "skipped",
        detail: "OS keychain disabled by MB_CLI_DISABLE_KEYRING",
        fix: null,
      },
    ]);
  });

  it("fails the keychain check, and fixes the config check there, for a saved key whose own entry the keychain refuses", async () => {
    delete process.env["MB_CLI_DISABLE_KEYRING"];
    await writeProfile({ url: URL_BASE, apiKey: "mb_doctor_test_key" });
    hoisted.refusedAccounts.add(account.profileApiKey("default"));
    stubFetch(metabase(LICENSED_66));

    const report = await runDoctor();

    expect([
      row(report, "config")?.fix,
      row(report, "credential-storage"),
      row(report, "keychain"),
    ]).toEqual([
      "Unlock or set up the OS keychain.",
      { check: "credential-storage", status: "ok", detail: "OS keychain", fix: null },
      {
        check: "keychain",
        status: "fail",
        detail: `couldn't read the saved credential: ${ENTRY_REFUSED}`,
        fix: "Unlock or set up the OS keychain.",
      },
    ]);
  });

  it("fixes the config check at the keychain for an OAuth login whose own entry the keychain refuses", async () => {
    delete process.env["MB_CLI_DISABLE_KEYRING"];
    await writeOAuthProfile(URL_BASE, OAUTH);
    hoisted.refusedAccounts.add(account.profileOAuthRefresh("default"));
    stubFetch(metabase(LICENSED_66));

    expect(row(await runDoctor(), "config")?.fix).toBe("Unlock or set up the OS keychain.");
  });

  it("prints the worktree's needs in a help paragraph of their own", () => {
    expect(getMetabaseAugment(doctorCommand)?.details?.split("\n\n")).toContain(
      `It runs on every supported server, and needs ${featureMention("remoteSyncWorktrees")} only to look up a worktree id that \`--worktree\`, \`MB_WORKTREE_ID\` or the profile sets. It asks the server for the worktree that's set, \`main\` included, so a server that lets only an admin choose a worktree fails the \`worktree\` check for anyone else.`,
    );
  });
});
