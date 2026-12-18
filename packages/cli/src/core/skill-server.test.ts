import { chmodSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { type ArgsDef, type CommandDef, runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ZodType } from "zod";

import type { OAuthCredential } from "@metabase/client/auth/credential";
import { parseJson } from "@metabase/client/json";
import {
  type CapturedFetchCall,
  captureFetch,
  probeResponse,
} from "@metabase/client/testing/fetch-capture";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { PROBE_PATH, PROBE_TIMEOUT_MS } from "@metabase/client/version/probe";
import { createServerProfile } from "@metabase/client/version/profile";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
  refreshes: { count: 0 },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("./auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

vi.mock("@metabase/client/auth/oauth-session", () => ({
  refreshOAuthCredential: async (
    _url: string,
    credential: OAuthCredential,
  ): Promise<OAuthCredential> => {
    hoisted.refreshes.count += 1;
    return {
      ...credential,
      accessToken: "rotated-access",
      refreshToken: "rotated-refresh",
      expiresAt: "2099-01-01T00:00:00.000Z",
    };
  },
  revokeOAuthCredential: async () => true,
}));

import skillsGetCommand, { SkillGetEnvelope } from "../commands/skills/get";
import { profilesFilePath, writeOAuthProfile, writeProfile } from "./auth/storage";
import { probeAt, setupTempConfigHome, type TempConfigHome } from "./auth/temp-config-home";
import { ENV_API_KEY, ENV_PROFILE, ENV_SKILLS_DIR, ENV_URL, ENV_WORKTREE_ID } from "./env";
import {
  createTempSkillsDir,
  GAMMA_SKILL_MD,
  GAMMA_WITHOUT_ACTIVATION,
  type TempSkillsDir,
} from "./temp-skills-dir";

interface CapturedStream {
  text: () => string;
  parse: <T>(schema: ZodType<T>) => T;
}

function capture(stream: NodeJS.WriteStream): CapturedStream {
  const chunks: string[] = [];
  vi.spyOn(stream, "write").mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  return {
    text: () => chunks.join(""),
    parse: <T>(schema: ZodType<T>) => parseJson(chunks.join(""), schema, { source: "stdout" }),
  };
}

interface CommandRun {
  exitCode: typeof process.exitCode;
  stdout: CapturedStream;
  stderr: CapturedStream;
}

async function runSkills<T extends ArgsDef>(
  command: CommandDef<T>,
  rawArgs: string[],
): Promise<CommandRun> {
  process.exitCode = 0;
  const stdout = capture(process.stdout);
  const stderr = capture(process.stderr);
  try {
    await runCommand(command, { rawArgs });
  } finally {
    vi.mocked(process.stdout.write).mockRestore();
    vi.mocked(process.stderr.write).mockRestore();
  }
  return { exitCode: process.exitCode, stdout, stderr };
}

// Every header a credential travels in, so a probe that carried one shows it.
const CREDENTIAL_HEADERS = ["x-api-key", "authorization", "x-metabase-session"];

function credentialsSent(calls: readonly CapturedFetchCall[]): string[] {
  return calls.flatMap((call) =>
    CREDENTIAL_HEADERS.flatMap((name) => {
      const value = call.headers[name];
      return value === undefined ? [] : [`${name}: ${value}`];
    }),
  );
}

// What AbortSignal.timeout aborts with, raised when the test picks rather than after ten seconds.
// A fetch whose answer sends its headers and then never ends its body, so only the request's
// signal can end the read.
function stallingAfterHeaders(): typeof fetch {
  return async (_input, init) => {
    const signal = init?.signal;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        signal?.addEventListener("abort", () => controller.error(signal.reason));
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
  };
}

// The connection the shell running the tests may carry, legacy names included; each test sets its own.
const CONNECTION_ENV = [
  ENV_URL,
  ENV_API_KEY,
  ENV_PROFILE,
  ENV_WORKTREE_ID,
  "METABASE_URL",
  "METABASE_API_KEY",
  "METABASE_PROFILE",
  "METABASE_WORKTREE_ID",
];

const UNFILTERED_PREFIX = "Skills are unfiltered, since no server could be read: ";

const UNFILTERED_GAMMA = {
  returned: 1,
  offset: 0,
  total: 1,
  has_more: false,
  next_offset: null,
  unavailable: null,
  data: [
    {
      name: "gamma",
      description: "The transform skill.",
      body: GAMMA_SKILL_MD,
      references: [],
      templates: [],
    },
  ],
};

const FILTERED_GAMMA_AT_60 = {
  ...UNFILTERED_GAMMA,
  unavailable: [],
  data: [{ ...UNFILTERED_GAMMA.data[0], body: GAMMA_WITHOUT_ACTIVATION }],
};

const ISSUER_URL = "https://oauth.example.com";
const EXPIRED = "2000-01-01T00:00:00.000Z";
const LIVE = "2099-01-01T00:00:00.000Z";

function oauthCredential(expiresAt: string): OAuthCredential {
  return {
    kind: "oauth",
    accessToken: "stored-access",
    refreshToken: "stored-refresh",
    expiresAt,
    clientId: "client-1",
  };
}

const READ_ONLY_DIR_MODE = 0o500;
const OWNER_DIR_MODE = 0o700;
const NO_ACCESS_FILE_MODE = 0o000;
const OWNER_FILE_MODE = 0o600;

describe("the skills probe", () => {
  let skills: TempSkillsDir;
  let home: TempConfigHome;
  let originalExitCode: typeof process.exitCode;

  beforeEach(() => {
    originalExitCode = process.exitCode;
    hoisted.store.clear();
    hoisted.refreshes.count = 0;
    home = setupTempConfigHome();
    for (const name of CONNECTION_ENV) {
      vi.stubEnv(name, undefined);
    }
    skills = createTempSkillsDir();
    vi.stubEnv(ENV_SKILLS_DIR, skills.path);
  });

  afterEach(() => {
    process.exitCode = originalExitCode;
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
    skills.cleanup();
    home.cleanup();
  });

  it("never sends the profile's API key to the host MB_URL names, nor to the profile's own", async () => {
    await writeProfile(
      { url: "https://prod.example.com", apiKey: "profile-secret-key" },
      "default",
    );
    vi.stubEnv(ENV_URL, "https://other.example.com");
    const probe = captureFetch([probeResponse(createServerProfile(probeAt(60)))]);
    vi.stubGlobal("fetch", probe.fetch);

    const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

    expect(probe.calls.map((call) => call.url)).toEqual([`https://other.example.com${PROBE_PATH}`]);
    expect(credentialsSent(probe.calls)).toEqual([]);
    expect(run.stdout.parse(SkillGetEnvelope)).toEqual(FILTERED_GAMMA_AT_60);
  });

  it("sends no credential with the probe, so a redirect has none to carry to another host", async () => {
    vi.stubEnv(ENV_URL, "https://mb.example.com");
    vi.stubEnv(ENV_API_KEY, "mb_skills_test_key");
    const probe = captureFetch([probeResponse(createServerProfile(probeAt(60)))]);
    vi.stubGlobal("fetch", probe.fetch);

    const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

    expect(probe.calls.map((call) => call.url)).toEqual([`https://mb.example.com${PROBE_PATH}`]);
    expect(credentialsSent(probe.calls)).toEqual([]);
    expect(run.stderr.text()).toBe("");
    expect(run.stdout.parse(SkillGetEnvelope)).toEqual(FILTERED_GAMMA_AT_60);
  });

  // The start of the password reads as a port that does not parse, so the client refuses the URL
  // when the cached probe is looked up for it.
  it.each(["pa/ss", "pa?ss", "pa#ss"])(
    "never prints an MB_URL password %j, which leaves a port that does not parse",
    async (password) => {
      await writeOAuthProfile(ISSUER_URL, oauthCredential(LIVE), "default");
      vi.stubEnv(ENV_URL, `https://reader:${password}@evil.example.com`);
      const probe = captureFetch([]);
      vi.stubGlobal("fetch", probe.fetch);

      const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

      expect(run.stderr.text()).toBe(`${UNFILTERED_PREFIX}URL must have a valid host and port\n`);
      expect(run.exitCode).toBe(0);
      expect(probe.calls).toEqual([]);
    },
  );

  it.each(["12/ss", "12?ss", "12#ss", "443/pa%2Fss"])(
    "never prints an MB_URL password %j, which ends the host early",
    async (password) => {
      await writeOAuthProfile(ISSUER_URL, oauthCredential(LIVE), "default");
      vi.stubEnv(ENV_URL, `https://reader:${password}@evil.example.com`);
      const probe = captureFetch([]);
      vi.stubGlobal("fetch", probe.fetch);

      const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

      expect(run.stderr.text()).toBe(
        `${UNFILTERED_PREFIX}MB_URL is not a valid URL: an \`@\` follows its host, as when a password holds an unencoded \`/\`, \`?\` or \`#\`.\n`,
      );
      expect(run.exitCode).toBe(0);
      expect(probe.calls).toEqual([]);
    },
  );

  it.each(["hunter2", "pa ss", "p@ss"])(
    "probes the server an MB_URL with the password %j names, without the password",
    async (password) => {
      await writeOAuthProfile(ISSUER_URL, oauthCredential(LIVE), "default");
      vi.stubEnv(ENV_URL, `https://reader:${password}@mb.example.com`);
      const probe = captureFetch([probeResponse(createServerProfile(probeAt(60)))]);
      vi.stubGlobal("fetch", probe.fetch);

      const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

      expect(probe.calls.map((call) => call.url)).toEqual([`https://mb.example.com${PROBE_PATH}`]);
      expect(credentialsSent(probe.calls)).toEqual([]);
      expect(run.stderr.text()).toBe("");
      expect(run.stdout.parse(SkillGetEnvelope)).toEqual(FILTERED_GAMMA_AT_60);
    },
  );

  it("leaves skills unfiltered, saying why, for an MB_URL the URL parser refuses", async () => {
    vi.stubEnv(ENV_URL, "http://exa mple.com");
    vi.stubEnv(ENV_API_KEY, "mb_skills_test_key");
    const probe = captureFetch([]);
    vi.stubGlobal("fetch", probe.fetch);

    const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

    expect(run.stderr.text()).toBe(`${UNFILTERED_PREFIX}URL must have a valid host and port\n`);
    expect(run.exitCode).toBe(0);
    expect(run.stdout.parse(SkillGetEnvelope)).toEqual(UNFILTERED_GAMMA);
    expect(probe.calls).toEqual([]);
  });

  it("leaves skills unfiltered, saying why, when the probe's answer stalls after its headers", async () => {
    // The request's deadline is a timer, started before the fetch: once the headers arrive, the
    // clock runs past it.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const stalling = stallingAfterHeaders();
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      const response = await stalling(input, init);
      setImmediate(() => vi.advanceTimersByTime(PROBE_TIMEOUT_MS));
      return response;
    });
    vi.stubEnv(ENV_URL, "https://stalls.example.com");

    const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

    expect(run.stderr.text()).toBe(
      `${UNFILTERED_PREFIX}https://stalls.example.com did not answer the probe: Request timed out after ${PROBE_TIMEOUT_MS}ms\n`,
    );
    expect(run.exitCode).toBe(0);
    expect(run.stdout.parse(SkillGetEnvelope)).toEqual(UNFILTERED_GAMMA);
  });

  it("leaves skills unfiltered, saying why, when the profiles file cannot be read", async () => {
    await writeProfile(
      { url: "https://prod.example.com", apiKey: "profile-secret-key" },
      "default",
    );
    vi.stubEnv(ENV_URL, "https://mb.example.com");
    vi.stubEnv(ENV_API_KEY, "mb_skills_test_key");
    const probe = captureFetch([]);
    vi.stubGlobal("fetch", probe.fetch);
    chmodSync(profilesFilePath(), NO_ACCESS_FILE_MODE);

    try {
      const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

      expect(run.stderr.text()).toBe(
        `${UNFILTERED_PREFIX}${profilesFilePath()} could not be read (EACCES)\n`,
      );
      expect(run.exitCode).toBe(0);
      expect(run.stdout.parse(SkillGetEnvelope)).toEqual(UNFILTERED_GAMMA);
    } finally {
      chmodSync(profilesFilePath(), OWNER_FILE_MODE);
    }
  });

  it("escapes the server's control characters in the notice", async () => {
    vi.stubEnv(ENV_URL, "https://evil.example.com");
    const [esc, bel, rlo] = [0x1b, 0x07, 0x202e].map((code) => String.fromCodePoint(code));
    const body = `boom${esc}[2J${esc}]8;;https://x${bel}click${rlo}evil`;
    vi.stubGlobal(
      "fetch",
      captureFetch([new Response(body, { status: 500, headers: { "content-type": "text/plain" } })])
        .fetch,
    );

    const run = await runSkills(skillsGetCommand, ["gamma", "--format", "text"]);

    expect(run.stderr.text()).toBe(
      `${UNFILTERED_PREFIX}https://evil.example.com did not answer the probe: boom\\u001b[2J\\u001b]8;;https://x\\u0007click\\u202eevil\n`,
    );
  });

  it("names a server past the known range, as every command that reads one does", async () => {
    vi.stubEnv(ENV_URL, "https://mb.example.com");
    const past = KNOWN_RANGE.max + 1;
    const probe = captureFetch([probeResponse(createServerProfile(probeAt(past)))]);
    vi.stubGlobal("fetch", probe.fetch);

    const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

    expect(run.stderr.text()).toBe(
      `Metabase v0.${past}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${past}. Run \`mb upgrade\` for a newer CLI.\n`,
    );
  });

  describe("with an OAuth login and no recorded probe", () => {
    beforeEach(() => {
      vi.stubGlobal("fetch", captureFetch([probeResponse(createServerProfile(probeAt(60)))]).fetch);
    });

    it.each([
      ["a live token", LIVE],
      ["an expired token", EXPIRED],
    ])("refreshes nothing and saves nothing for %s", async (_label, expiresAt) => {
      await writeOAuthProfile(ISSUER_URL, oauthCredential(expiresAt), "default");
      const fileBefore = readFileSync(profilesFilePath(), "utf8");
      const keyringBefore = new Map(hoisted.store);

      const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

      expect(run.exitCode).toBe(0);
      expect(hoisted.refreshes.count).toBe(0);
      expect(readFileSync(profilesFilePath(), "utf8")).toBe(fileBefore);
      expect(hoisted.store).toEqual(keyringBefore);
      expect(run.stdout.parse(SkillGetEnvelope)).toEqual(FILTERED_GAMMA_AT_60);
    });

    it("prints the skills when the profile cannot be written", async () => {
      await writeOAuthProfile(ISSUER_URL, oauthCredential(EXPIRED), "default");
      const configDir = dirname(profilesFilePath());
      chmodSync(configDir, READ_ONLY_DIR_MODE);

      try {
        const run = await runSkills(skillsGetCommand, ["gamma", "--json"]);

        expect(run.stderr.text()).toBe("");
        expect(run.exitCode).toBe(0);
        expect(run.stdout.parse(SkillGetEnvelope)).toEqual(FILTERED_GAMMA_AT_60);
      } finally {
        chmodSync(configDir, OWNER_DIR_MODE);
      }
    });
  });
});
