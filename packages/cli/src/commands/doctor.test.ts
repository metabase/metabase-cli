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
}

const hoisted = vi.hoisted<Hoisted>(() => ({
  refreshError: null,
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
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
import doctorCommand from "./doctor";

const URL_BASE = "https://mb.example.com";
const REGISTRY = "https://registry.example.com";
const WORKTREE_ID = 7;
const WORKTREE_PATH = `/api/ee/remote-sync/worktree/${WORKTREE_ID}`;
const WORKTREE_HEADER = "x-metabase-worktree-id";
const USER_PATH = "/api/user/current";
const EXPIRED_AT = "2000-01-01T00:00:00.000Z";
const READ_ONLY_DIR_MODE = 0o500;
const OWNER_DIR_MODE = 0o700;
// Long enough for a lookup that waits on the registry before it contacts the server to give up.
const CONCURRENCY_WAIT_MS = 1_000;
const POLL_INTERVAL_MS = 10;

const USER = { id: 1, email: "ada@example.com", common_name: "Ada Lovelace", is_superuser: true };
const LICENSED_66 = probeAt(66, { remote_sync: true });
const UNLICENSED_66 = probeAt(66, { remote_sync: false });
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

  it("quotes no URL secret the server's answer holds", async () => {
    useApiKeyFromEnv();
    const message = "Sign in at https://ada:hunter2@sso.example.com/cb?token=t0k3n first.";
    stubFetch(metabase(LICENSED_66, () => jsonResponse({ message }, 500)));

    expect(row(await runDoctor(), "server")).toEqual({
      check: "server",
      status: "fail",
      detail: "Sign in at https://***@sso.example.com/cb first.",
      fix: "Check the URL, and that Metabase is running and reachable from here.",
    });
  });

  it("reports a profiles file the OS won't let it save as a failed config check", async () => {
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
          fix: "Correct the value or file the detail names.",
        },
        1,
      ]);
      expect(sent.filter((request) => request.path.startsWith("/api/"))).toEqual([]);
    } finally {
      chmodSync(configDir(), OWNER_DIR_MODE);
    }
  });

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
      fix: "Use `main`, or a Metabase that has worktrees.",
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
});
