import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ZodType } from "zod";

import { parseJson } from "@metabase/client/json";
import { captureFetch, probeResponse } from "@metabase/client/testing/fetch-capture";
import { PROBE_PATH } from "@metabase/client/version/probe";
import { createServerProfile } from "@metabase/client/version/profile";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
  UNREACHABLE_URL,
} from "../../core/auth/temp-config-home";
import { ENV_API_KEY, ENV_PROFILE, ENV_SKILLS_DIR, ENV_URL, ENV_WORKTREE_ID } from "../../core/env";
import { loadVisibleSkills, readSkillContent, SKILL_MD_FILENAME } from "../../core/skills";
import {
  createTempSkillsDir,
  GAMMA_SKILL_MD,
  GAMMA_WITH_ACTIVATION,
  GAMMA_WITHOUT_ACTIVATION,
  type TempSkillsDir,
} from "../../core/temp-skills-dir";
import { capListEnvelope } from "../../output/cap";
import { DEFAULT_MAX_BYTES, FULL_RANGE } from "../../output/types";
import { windowList } from "../../output/window";
import skillsGetCommand, { SkillGetEnvelope } from "./get";

interface CapturedStream {
  chunks: string[];
  parse: <T>(schema: ZodType<T>) => T;
}

function capture(stream: NodeJS.WriteStream): CapturedStream {
  const chunks: string[] = [];
  vi.spyOn(stream, "write").mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  return {
    chunks,
    parse: <T>(schema: ZodType<T>) => parseJson(chunks.join(""), schema, { source: "stdout" }),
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

const UNFILTERED_NOTICE =
  'Skills are unfiltered, since no server could be read: profile "default" does not exist and MB_URL is not set (run `mb auth login`, or set MB_URL).\n';

function gammaContent(body: string) {
  return {
    name: "gamma",
    description: "The transform skill.",
    body,
    references: [],
    templates: [],
  };
}

describe("skills get command", () => {
  let skills: TempSkillsDir;
  let home: TempConfigHome;
  let originalExitCode: typeof process.exitCode;

  beforeEach(() => {
    originalExitCode = process.exitCode;
    process.exitCode = 0;
    hoisted.store.clear();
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
    skills.cleanup();
    home.cleanup();
  });

  it("windows the text output rather than accepting --limit and ignoring it", async () => {
    const stdout = capture(process.stdout);

    await runCommand(skillsGetCommand, {
      rawArgs: ["alpha,beta", "--format", "text", "--limit", "1"],
    });

    expect(stdout.chunks.join("")).toBe(
      "---\nname: alpha\ndescription: The first skill.\n---\n\nAlpha instructions.\n",
    );
  });

  it("prints a skill as written, markers included, and `unavailable: null` with no server to read, saying why on stderr", async () => {
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--json"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      unavailable: null,
      data: [gammaContent(GAMMA_SKILL_MD)],
    });
    expect(stderr.chunks.join("")).toBe(UNFILTERED_NOTICE);
  });

  it("prints text off a terminal when no format is asked for, as a skill is a document to read", async () => {
    const stdout = capture(process.stdout);
    capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma"] });

    // Vitest's stdout is no terminal, where every other command prints JSON.
    expect(process.stdout.isTTY).toBeUndefined();
    expect(stdout.chunks.join("")).toBe(`${GAMMA_SKILL_MD.trimEnd()}\n`);
  });

  it("prints the JSON envelope for --format json, as for --json", async () => {
    const stdout = capture(process.stdout);
    capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--format", "json"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      unavailable: null,
      data: [gammaContent(GAMMA_SKILL_MD)],
    });
  });

  it("says in text mode too that nothing was filtered with no server to read", async () => {
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--format", "text"] });

    expect(stdout.chunks.join("")).toBe(`${GAMMA_SKILL_MD.trimEnd()}\n`);
    expect(stderr.chunks.join("")).toBe(UNFILTERED_NOTICE);
  });

  it("filters by the server MB_URL names, probed, when no profile holds a probe", async () => {
    vi.stubEnv(ENV_URL, "https://mb.example.com");
    vi.stubEnv(ENV_API_KEY, "mb_skills_test_key");
    const probe = captureFetch([probeResponse(createServerProfile(probeAt(60)))]);
    vi.stubGlobal("fetch", probe.fetch);
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--json"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      unavailable: [],
      data: [gammaContent(GAMMA_WITHOUT_ACTIVATION)],
    });
    expect(probe.calls.map((call) => call.url)).toEqual([`https://mb.example.com${PROBE_PATH}`]);
    expect(stderr.chunks).toEqual([]);
  });

  it("leaves skills unfiltered, saying why, when MB_URL is not a URL", async () => {
    vi.stubEnv(ENV_URL, "mb.example.com");
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--format", "text"] });

    expect(stdout.chunks.join("")).toBe(`${GAMMA_SKILL_MD.trimEnd()}\n`);
    expect(stderr.chunks.join("")).toBe(
      "Skills are unfiltered, since no server could be read: URL must start with http:// or https://\n",
    );
  });

  it("refuses a call naming no skill before it asks any server", async () => {
    vi.stubEnv(ENV_URL, "https://mb.example.com");
    vi.stubEnv(ENV_API_KEY, "mb_skills_test_key");
    const probe = captureFetch([]);
    vi.stubGlobal("fetch", probe.fetch);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["--format", "text"] });

    expect(stderr.chunks.join("")).toBe(
      "provide a skill name (comma-separated for multiple) or --all\n",
    );
    expect(process.exitCode).toBe(2);
    expect(probe.calls).toEqual([]);
  });

  it("leaves skills unfiltered, saying why, when the server MB_URL names does not answer the probe", async () => {
    vi.stubEnv(ENV_URL, UNREACHABLE_URL);
    vi.stubEnv(ENV_API_KEY, "mb_skills_test_key");
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--json"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      unavailable: null,
      data: [gammaContent(GAMMA_SKILL_MD)],
    });
    expect(stderr.chunks.join("")).toContain(
      `Skills are unfiltered, since no server could be read: ${UNREACHABLE_URL} did not answer the probe: `,
    );
  });

  it("withholds a skill the cached server lacks a feature for and reports it under `unavailable`", async () => {
    const probedAt = await seedProbedProfile("default", probeAt(58));
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--json"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 0,
      offset: 0,
      total: 0,
      has_more: false,
      next_offset: null,
      unavailable: [
        {
          name: "gamma",
          failure: {
            reason: "version-too-old",
            detail:
              "This operation requires Metabase v59+ (this server is v0.58.0). Upgrade Metabase to use it.",
            feature: "transforms",
            since: 59,
            tokenFeature: null,
            serverVersion: "v0.58.0",
          },
        },
      ],
      data: [],
    });
    expect(stderr.chunks.join("")).toBe(
      'Skipped skill "gamma": This operation requires Metabase v59+ (this server is v0.58.0). Upgrade Metabase to use it. Pass --unfiltered to print it anyway.\n' +
        `Skills are filtered by profile "default"'s server as last recorded at ${probedAt} (run \`mb auth list\` to probe it again).\n`,
    );
  });

  it("prints nothing but the skipped note in text mode for a withheld skill", async () => {
    const probedAt = await seedProbedProfile("default", probeAt(58));
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--format", "text"] });

    expect(stdout.chunks).toEqual([]);
    expect(stderr.chunks.join("")).toBe(
      'Skipped skill "gamma": This operation requires Metabase v59+ (this server is v0.58.0). Upgrade Metabase to use it. Pass --unfiltered to print it anyway.\n' +
        `Skills are filtered by profile "default"'s server as last recorded at ${probedAt} (run \`mb auth list\` to probe it again).\n`,
    );
  });

  it("filters by the cached probe for the URL MB_URL names without asking the server", async () => {
    await seedProbedProfile("default", probeAt(60));
    vi.stubEnv(ENV_URL, UNREACHABLE_URL);
    vi.stubEnv(ENV_API_KEY, "mb_skills_test_key");
    const probe = captureFetch([probeResponse(createServerProfile(probeAt(61)))]);
    vi.stubGlobal("fetch", probe.fetch);
    const stdout = capture(process.stdout);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--json"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      unavailable: [],
      data: [gammaContent(GAMMA_WITHOUT_ACTIVATION)],
    });
    expect(probe.calls).toEqual([]);
  });

  it("--unfiltered asks no server, though MB_URL and MB_API_KEY name one", async () => {
    vi.stubEnv(ENV_URL, "https://mb.example.com");
    vi.stubEnv(ENV_API_KEY, "mb_skills_test_key");
    const probe = captureFetch([probeResponse(createServerProfile(probeAt(60)))]);
    vi.stubGlobal("fetch", probe.fetch);
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--unfiltered", "--json"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      unavailable: null,
      data: [gammaContent(GAMMA_SKILL_MD)],
    });
    expect(probe.calls).toEqual([]);
    expect(stderr.chunks).toEqual([]);
  });

  it("strips a section the cached server lacks the feature for", async () => {
    await seedProbedProfile("default", probeAt(60));
    const stdout = capture(process.stdout);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--json"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      unavailable: [],
      data: [gammaContent(GAMMA_WITHOUT_ACTIVATION)],
    });
  });

  it("keeps a section the cached server has the feature for, without its markers", async () => {
    await seedProbedProfile("default", probeAt(61));
    const stdout = capture(process.stdout);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--format", "text"] });

    expect(stdout.chunks.join("")).toBe(`${GAMMA_WITH_ACTIVATION.trimEnd()}\n`);
  });

  it("--unfiltered with a name prints that skill as written regardless of the cached server", async () => {
    await seedProbedProfile("default", probeAt(58));
    const stdout = capture(process.stdout);
    const stderr = capture(process.stderr);

    await runCommand(skillsGetCommand, { rawArgs: ["gamma", "--unfiltered", "--json"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      unavailable: null,
      data: [gammaContent(GAMMA_SKILL_MD)],
    });
    expect(stderr.chunks).toEqual([]);
  });

  it("--all alone selects every non-hidden skill as the cached server can use it", async () => {
    await seedProbedProfile("default", probeAt(58));
    const stdout = capture(process.stdout);

    await runCommand(skillsGetCommand, { rawArgs: ["--all", "--json", "--max-bytes", "0"] });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 2,
      offset: 0,
      total: 2,
      has_more: false,
      next_offset: null,
      unavailable: [
        {
          name: "gamma",
          failure: {
            reason: "version-too-old",
            detail:
              "This operation requires Metabase v59+ (this server is v0.58.0). Upgrade Metabase to use it.",
            feature: "transforms",
            since: 59,
            tokenFeature: null,
            serverVersion: "v0.58.0",
          },
        },
      ],
      data: [
        {
          name: "alpha",
          description: "The first skill.",
          body: "---\nname: alpha\ndescription: The first skill.\n---\n\nAlpha instructions.\n",
          references: [],
          templates: [],
        },
        {
          name: "beta",
          description: "The second skill.",
          body: "---\nname: beta\ndescription: The second skill.\n---\n\nBeta instructions.\n",
          references: [],
          templates: [],
        },
      ],
    });
  });

  it("--all --unfiltered prints every non-hidden skill as written", async () => {
    await seedProbedProfile("default", probeAt(58));
    const stdout = capture(process.stdout);

    await runCommand(skillsGetCommand, {
      rawArgs: ["--all", "--unfiltered", "--json", "--max-bytes", "0"],
    });

    expect(stdout.parse(SkillGetEnvelope)).toEqual({
      returned: 3,
      offset: 0,
      total: 3,
      has_more: false,
      next_offset: null,
      unavailable: null,
      data: [
        {
          name: "alpha",
          description: "The first skill.",
          body: "---\nname: alpha\ndescription: The first skill.\n---\n\nAlpha instructions.\n",
          references: [],
          templates: [],
        },
        {
          name: "beta",
          description: "The second skill.",
          body: "---\nname: beta\ndescription: The second skill.\n---\n\nBeta instructions.\n",
          references: [],
          templates: [],
        },
        gammaContent(GAMMA_SKILL_MD),
      ],
    });
  });

  describe("the output cap", () => {
    const DELTA_LINE = "Delta instructions.\n";
    const DELTA_SKILL_MD = `---\nname: delta\ndescription: The long skill.\n---\n\n${DELTA_LINE.repeat(
      Math.ceil(DEFAULT_MAX_BYTES / DELTA_LINE.length),
    )}`;
    const deltaContent = {
      name: "delta",
      description: "The long skill.",
      body: DELTA_SKILL_MD,
      references: [],
      templates: [],
    };

    beforeEach(() => {
      mkdirSync(join(skills.path, "delta"));
      writeFileSync(join(skills.path, "delta", SKILL_MD_FILENAME), DELTA_SKILL_MD, "utf8");
    });

    it("prints a skill named on the command line whole, though it is over the default cap", async () => {
      const stdout = capture(process.stdout);

      await runCommand(skillsGetCommand, { rawArgs: ["delta", "--json"] });

      expect(stdout.parse(SkillGetEnvelope)).toEqual({
        returned: 1,
        offset: 0,
        total: 1,
        has_more: false,
        next_offset: null,
        unavailable: null,
        data: [deltaContent],
      });
    });

    it("caps a named skill at a --max-bytes the caller types", async () => {
      const stdout = capture(process.stdout);

      await runCommand(skillsGetCommand, {
        rawArgs: ["delta", "--json", "--max-bytes", String(DEFAULT_MAX_BYTES)],
      });

      const whole = { ...windowList([deltaContent], FULL_RANGE), unavailable: null };
      expect(stdout.parse(SkillGetEnvelope)).toEqual(capListEnvelope(whole, DEFAULT_MAX_BYTES));
    });

    it("keeps the default cap for --all", async () => {
      const stdout = capture(process.stdout);

      await runCommand(skillsGetCommand, { rawArgs: ["--all", "--json"] });

      const payloads = loadVisibleSkills().map((info) =>
        readSkillContent(info, { includeExtras: false, profile: null }),
      );
      const whole = { ...windowList(payloads, FULL_RANGE), unavailable: null };
      expect(stdout.parse(SkillGetEnvelope)).toEqual(capListEnvelope(whole, DEFAULT_MAX_BYTES));
    });

    it("prints --all off a terminal as the capped JSON envelope when no format is asked for", async () => {
      const stdout = capture(process.stdout);

      await runCommand(skillsGetCommand, { rawArgs: ["--all"] });

      const payloads = loadVisibleSkills().map((info) =>
        readSkillContent(info, { includeExtras: false, profile: null }),
      );
      const whole = { ...windowList(payloads, FULL_RANGE), unavailable: null };
      expect(stdout.parse(SkillGetEnvelope)).toEqual(capListEnvelope(whole, DEFAULT_MAX_BYTES));
    });
  });
});

// `core` is the skill every agent is told to load first, and a skill is one indivisible row: once
// the first row outgrows the default cap, `get --all --json` opens on an empty window. The
// ceiling belongs at commit time, not in an agent session.
describe("the shipped skills", () => {
  it("open `get --all --json` with core under the default output cap", () => {
    const payloads = loadVisibleSkills().map((info) =>
      readSkillContent(info, { includeExtras: false, profile: null }),
    );
    const envelope = { ...windowList(payloads, FULL_RANGE), unavailable: null };

    expect(capListEnvelope(envelope, DEFAULT_MAX_BYTES).data[0]?.name).toBe("core");
  });
});
