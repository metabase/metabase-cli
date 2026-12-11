import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
  probeResponse,
} from "@metabase/client/testing/fetch-capture";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { PROBE_PATH } from "@metabase/client/version/probe";
import { createServerProfile } from "@metabase/client/version/profile";

import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../../core/auth/temp-config-home";
import { installDataAppVite } from "../../runtime/temp-data-app-vite";
import { NANO_ID_PATTERN } from "../nano-id";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

const { default: generateCommand } = await import("./generate");

const SERVER_URL = "http://mb.example.com";
const GENERATE_URL = `${SERVER_URL}/api/ee/http-action/generate`;

// A server newer than the CLI knows, so HTTP actions are there whatever the CLI's known range.
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);
const SERVER = probeAt(SERVER_MAJOR, { "data-apps": true });
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const DATA_ACTIONS = join("collections", "data_actions");
const GITHUB = join(DATA_ACTIONS, "github");
const LINEAR = join(DATA_ACTIONS, "linear", "projects");

const GITHUB_ID = "GiThUbFoLdEr0EnTiTy01";
const LINEAR_ID = "LiNeArFoLdEr0EnTiTy01";

const RELEASE_ID = "_PzCVPrBRuQQGv2a9yWLQ";
const TAGS_ID = "TaGsAcTiOn0EnTiTyId01";
const PROJECTS_ID = "IwaI5-PYmhsiVnX69YEH2";

interface Status {
  status: string;
  reasons: string[];
}

const OK: Status = { status: "ok", reasons: [] };

interface Definition {
  entity_id: string;
  name: string;
  type: "http_action";
  http_action: { service: string; request: { method: string; path: string } };
}

function definition(entityId: string, name: string, path: string): Definition {
  return {
    entity_id: entityId,
    name,
    type: "http_action",
    http_action: { service: "VUzxi6MLcA1ZH8b6GLL8N", request: { method: "GET", path } },
  };
}

const RELEASE = definition(RELEASE_ID, "githubLatestRelease", "/releases/latest");
const TAGS = definition(TAGS_ID, "githubTags", "/tags");
const PROJECTS = definition(PROJECTS_ID, "linearProjects", "/projects");

// The file Metabase writes for `value`: its keys sorted, as an export writes them.
function actionYaml(value: Definition, collectionId: string | null): string {
  const collection = collectionId === null ? "" : `collection_id: ${collectionId}\n`;
  return `${collection}entity_id: ${value.entity_id}\nname: ${value.name}\ntype: http_action\nserdes/meta:\n- model: Action\n`;
}

function answer(
  value: Definition,
  fileName: string,
  collectionId: string | null,
  status = OK,
): Response {
  return jsonResponse({ file_name: fileName, contents: actionYaml(value, collectionId), status });
}

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  sent: unknown[];
  urls: string[];
}

let home: TempConfigHome;
let root: string;
let previousExitCode: typeof process.exitCode;

function write(path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

function writeDefinitions(dir: string, exports: Record<string, object>): void {
  const body = Object.entries(exports)
    .map(([name, value]) => `export const ${name} = ${JSON.stringify(value, null, 2)} as const;\n`)
    .join("\n");
  write(join(dir, "metabase.http-actions.ts"), body === "" ? "export {};\n" : body);
}

function writeFolder(dir: string, entityId: string): void {
  write(`${dir}.yaml`, `entity_id: ${entityId}\nname: ${dir}\nnamespace: data_actions\n`);
}

function filesIn(dir: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(join(root, dir), { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [entry.name, readFileSync(join(root, dir, entry.name), "utf8")]),
  );
}

beforeEach(async () => {
  hoisted.store.clear();
  home = setupTempConfigHome();
  root = join(home.path, "repo");
  installDataAppVite(join(root, "data_apps", "ops"));
  writeFolder(GITHUB, GITHUB_ID);
  writeFolder(LINEAR, LINEAR_ID);
  for (const name of ["URL", "API_KEY", "PROFILE"]) {
    delete process.env[`MB_${name}`];
    delete process.env[`METABASE_${name}`];
  }
  previousExitCode = process.exitCode;
  process.exitCode = 0;
  await seedProbedProfile("default", SERVER, {
    url: SERVER_URL,
    apiKey: "secret-key",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  home.cleanup();
  process.exitCode = previousExitCode;
});

async function run(script: FetchScript = []): Promise<CliRun> {
  const capture = captureFetch(script);
  vi.stubGlobal("fetch", capture.fetch);
  let stdout = "";
  let stderr = "";
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  try {
    await runCommand(generateCommand, { rawArgs: [] });
  } finally {
    vi.restoreAllMocks();
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  const sent = capture.calls.map((call) =>
    typeof call.body === "string"
      ? parseJson(call.body, z.unknown(), { source: "request" })
      : call.body,
  );
  return { stdout, stderr, exitCode, sent, urls: capture.calls.map((call) => call.url) };
}

function errorEnvelope(category: string, message: string, exitCode: number): string {
  return JSON.stringify({ ok: false, error: { category, message, exitCode } });
}

describe("http-action generate", () => {
  it("writes each definition's file beside its definition file, with its folder's entity ID as collection_id, a folder the instance may not have yet", async () => {
    writeDefinitions(GITHUB, { githubLatestRelease: RELEASE });
    writeDefinitions(LINEAR, { linearProjects: PROJECTS });
    writeDefinitions(DATA_ACTIONS, { githubTags: TAGS });

    const result = await run([
      answer(RELEASE, "githublatestrelease.yaml", GITHUB_ID),
      answer(PROJECTS, "linearprojects.yaml", LINEAR_ID),
      answer(TAGS, "githubtags.yaml", null),
    ]);

    expect(result).toEqual({
      stdout: [
        `Wrote ${join(GITHUB, "githublatestrelease.yaml")}.`,
        "It can run on this instance.",
        `Wrote ${join(LINEAR, "linearprojects.yaml")}.`,
        "It can run on this instance.",
        `Wrote ${join(DATA_ACTIONS, "githubtags.yaml")}.`,
        "It can run on this instance.",
        "",
      ].join("\n"),
      stderr: NEWER_NOTICE,
      exitCode: 0,
      // the definition files in byte order, the root's last
      sent: [
        { definition: { ...RELEASE, collection_id: GITHUB_ID } },
        { definition: { ...PROJECTS, collection_id: LINEAR_ID } },
        { definition: TAGS },
      ],
      urls: [GENERATE_URL, GENERATE_URL, GENERATE_URL],
    });
    expect(filesIn(GITHUB)).toEqual({
      "githublatestrelease.yaml": actionYaml(RELEASE, GITHUB_ID),
      "metabase.http-actions.ts": expect.any(String),
    });
    expect(filesIn(LINEAR)).toEqual({
      "linearprojects.yaml": actionYaml(PROJECTS, LINEAR_ID),
      "metabase.http-actions.ts": expect.any(String),
    });
    expect(filesIn(DATA_ACTIONS)).toEqual({
      "githubtags.yaml": actionYaml(TAGS, null),
      "github.yaml": expect.any(String),
      "metabase.http-actions.ts": expect.any(String),
    });
  });

  it("writes a renamed action's file in place of its old one", async () => {
    write(join(GITHUB, "githublatestrelease.yaml"), actionYaml(RELEASE, GITHUB_ID));
    const renamed = { ...RELEASE, name: "githubRelease" };
    writeDefinitions(GITHUB, { githubRelease: renamed });

    const result = await run([answer(renamed, "githubrelease.yaml", GITHUB_ID)]);

    expect(result).toEqual({
      stdout: `Wrote ${join(GITHUB, "githubrelease.yaml")} in place of ${join(GITHUB, "githublatestrelease.yaml")}.\nIt can run on this instance.\n`,
      stderr: NEWER_NOTICE,
      exitCode: 0,
      sent: [{ definition: { ...renamed, collection_id: GITHUB_ID } }],
      urls: [GENERATE_URL],
    });
    expect(filesIn(GITHUB)).toEqual({
      "githubrelease.yaml": actionYaml(renamed, GITHUB_ID),
      "metabase.http-actions.ts": expect.any(String),
    });
  });

  it("moves an action's file, and its collection_id, to the folder its definition moved to", async () => {
    write(join(GITHUB, "githublatestrelease.yaml"), actionYaml(RELEASE, GITHUB_ID));
    writeDefinitions(GITHUB, {});
    writeDefinitions(LINEAR, { githubLatestRelease: RELEASE });

    const result = await run([answer(RELEASE, "githublatestrelease.yaml", LINEAR_ID)]);

    expect(result).toEqual({
      stdout: `Wrote ${join(LINEAR, "githublatestrelease.yaml")} in place of ${join(GITHUB, "githublatestrelease.yaml")}.\nIt can run on this instance.\n`,
      stderr: NEWER_NOTICE,
      exitCode: 0,
      sent: [{ definition: { ...RELEASE, collection_id: LINEAR_ID } }],
      urls: [GENERATE_URL],
    });
    expect(filesIn(GITHUB)).toEqual({ "metabase.http-actions.ts": "export {};\n" });
    expect(filesIn(LINEAR)).toEqual({
      "githublatestrelease.yaml": actionYaml(RELEASE, LINEAR_ID),
      "metabase.http-actions.ts": expect.any(String),
    });
  });

  it("removes the file of an action no definition holds, without calling Metabase", async () => {
    write(join(GITHUB, "githublatestrelease.yaml"), actionYaml(RELEASE, GITHUB_ID));
    writeDefinitions(GITHUB, {});

    const result = await run();

    expect(result).toEqual({
      stdout: `Removed ${join(GITHUB, "githublatestrelease.yaml")}: no definition holds its action.\n`,
      stderr: "",
      exitCode: 0,
      sent: [],
      urls: [],
    });
    expect(filesIn(GITHUB)).toEqual({ "metabase.http-actions.ts": "export {};\n" });
  });

  it("keeps the file of a definition Metabase refuses, writes the others, and exits 1", async () => {
    const oldRelease = actionYaml({ ...RELEASE, name: "oldName" }, GITHUB_ID);
    write(join(GITHUB, "githublatestrelease.yaml"), oldRelease);
    writeDefinitions(GITHUB, { githubLatestRelease: RELEASE, githubTags: TAGS });
    const refusal = "An HTTP action definition has no key http_actoin.";

    const result = await run([
      jsonResponse({ message: refusal }, 400),
      probeResponse(createServerProfile(SERVER)),
      answer(TAGS, "githubtags.yaml", GITHUB_ID),
    ]);

    expect(result).toEqual({
      stdout: [
        `Wrote ${join(GITHUB, "githubtags.yaml")}.`,
        "It can run on this instance.",
        `Refused githubLatestRelease of ${join(GITHUB, "metabase.http-actions.ts")}: ${refusal}`,
        "",
      ].join("\n"),
      stderr: `${NEWER_NOTICE}${errorEnvelope("failed", "1 definition was refused", 1)}\n`,
      exitCode: 1,
      // the client reads the server's profile to tell a refusal from a missing feature
      sent: [
        { definition: { ...RELEASE, collection_id: GITHUB_ID } },
        null,
        { definition: { ...TAGS, collection_id: GITHUB_ID } },
      ],
      urls: [GENERATE_URL, `${SERVER_URL}${PROBE_PATH}`, GENERATE_URL],
    });
    expect(filesIn(GITHUB)).toEqual({
      "githublatestrelease.yaml": oldRelease,
      "githubtags.yaml": actionYaml(TAGS, GITHUB_ID),
      "metabase.http-actions.ts": expect.any(String),
    });
  });

  it("refuses two definitions whose files Metabase names alike, keeping their files, and exits 1", async () => {
    const otherRelease = { ...TAGS, name: "githubLatestRelease" };
    writeDefinitions(GITHUB, { githubLatestRelease: RELEASE, otherRelease });
    const target = join(GITHUB, "githublatestrelease.yaml");
    const definitions = join(GITHUB, "metabase.http-actions.ts");

    const result = await run([
      answer(RELEASE, "githublatestrelease.yaml", GITHUB_ID),
      answer(otherRelease, "githublatestrelease.yaml", GITHUB_ID),
    ]);

    expect(result).toEqual({
      stdout: [
        `Refused githubLatestRelease of ${definitions}: ${target} is also the file of the action ${TAGS_ID}: give one of them another name.`,
        `Refused otherRelease of ${definitions}: ${target} is also the file of the action ${RELEASE_ID}: give one of them another name.`,
        "",
      ].join("\n"),
      stderr: `${NEWER_NOTICE}${errorEnvelope("failed", "2 definitions were refused", 1)}\n`,
      exitCode: 1,
      sent: [
        { definition: { ...RELEASE, collection_id: GITHUB_ID } },
        { definition: { ...otherRelease, collection_id: GITHUB_ID } },
      ],
      urls: [GENERATE_URL, GENERATE_URL],
    });
    expect(filesIn(GITHUB)).toEqual({ "metabase.http-actions.ts": expect.any(String) });
  });

  it("writes the file of an action that needs setup, names what it needs, and exits 1", async () => {
    writeDefinitions(GITHUB, { githubLatestRelease: RELEASE });
    const needsSetup = {
      status: "needs-setup",
      reasons: [
        "These secrets aren't set: github_token.",
        "These variables aren't set: github_url.",
      ],
    };

    const result = await run([answer(RELEASE, "githublatestrelease.yaml", GITHUB_ID, needsSetup)]);

    expect(result).toEqual({
      stdout: `Wrote ${join(GITHUB, "githublatestrelease.yaml")}.\nIt needs setup to run on this instance. These secrets aren't set: github_token. These variables aren't set: github_url.\n`,
      stderr: `${NEWER_NOTICE}${errorEnvelope("failed", "1 action isn't ready to run on this instance", 1)}\n`,
      exitCode: 1,
      sent: [{ definition: { ...RELEASE, collection_id: GITHUB_ID } }],
      urls: [GENERATE_URL],
    });
    expect(filesIn(GITHUB)).toEqual({
      "githublatestrelease.yaml": actionYaml(RELEASE, GITHUB_ID),
      "metabase.http-actions.ts": expect.any(String),
    });
  });

  it("says why an action can't run on the instance, and exits 1", async () => {
    writeDefinitions(GITHUB, { githubLatestRelease: RELEASE });
    const broken = { status: "broken", reasons: ["The service of this HTTP action is missing."] };

    const result = await run([answer(RELEASE, "githublatestrelease.yaml", GITHUB_ID, broken)]);

    expect(result).toEqual({
      stdout: `Wrote ${join(GITHUB, "githublatestrelease.yaml")}.\nIt can't run on this instance. The service of this HTTP action is missing.\n`,
      stderr: `${NEWER_NOTICE}${errorEnvelope("failed", "1 action isn't ready to run on this instance", 1)}\n`,
      exitCode: 1,
      sent: [{ definition: { ...RELEASE, collection_id: GITHUB_ID } }],
      urls: [GENERATE_URL],
    });
  });

  it("refuses, before any call, a folder of HTTP action files without a definition file, and writes nothing", async () => {
    const release = actionYaml(RELEASE, GITHUB_ID);
    write(join(GITHUB, "githublatestrelease.yaml"), release);
    writeDefinitions(LINEAR, { linearProjects: PROJECTS });

    const result = await run();

    expect(result).toEqual({
      stdout: "",
      stderr: `${errorEnvelope(
        "config",
        `These folders hold HTTP action files but no metabase.http-actions.ts: ${GITHUB}. Write each action's definition there first: \`mb http-action definition <file>\` prints an action file's definition.`,
        2,
      )}\n`,
      exitCode: 2,
      sent: [],
      urls: [],
    });
    expect(filesIn(GITHUB)).toEqual({ "githublatestrelease.yaml": release });
    expect(filesIn(LINEAR)).toEqual({ "metabase.http-actions.ts": expect.any(String) });
  });

  it("refuses, before any call, a definition without an entity_id, with a fresh one to give it, two with one entity_id, and one with a collection_id", async () => {
    const withoutId = { name: TAGS.name, type: TAGS.type, http_action: TAGS.http_action };
    writeDefinitions(GITHUB, {
      githubLatestRelease: RELEASE,
      githubTags: withoutId,
      sameRelease: { ...RELEASE, name: "sameRelease" },
    });
    writeDefinitions(LINEAR, { linearProjects: { ...PROJECTS, collection_id: LINEAR_ID } });
    const github = join(GITHUB, "metabase.http-actions.ts");
    const linear = join(LINEAR, "metabase.http-actions.ts");

    const result = await run();
    const freshIds = Array.from(
      result.stderr.matchAll(/such as \\"([^"\\]*)\\"/g),
      (match) => match[1] ?? "",
    );
    const [tagsId = "", sameId = ""] = freshIds;

    expect(freshIds).toEqual([
      expect.stringMatching(NANO_ID_PATTERN),
      expect.stringMatching(NANO_ID_PATTERN),
    ]);
    expect(tagsId).not.toBe(sameId);
    expect(result).toEqual({
      stdout: "",
      stderr: `${errorEnvelope(
        "config",
        [
          `githubTags of ${github} has no entity_id: give it a new one, such as "${tagsId}".`,
          `sameRelease of ${github} has the entity_id of githubLatestRelease of ${github}, ${RELEASE_ID}: give one of them a new one, such as "${sameId}".`,
          `linearProjects of ${linear} has a collection_id: leave it out, as its folder gives it one.`,
        ].join("\n"),
        2,
      )}\n`,
      exitCode: 2,
      sent: [],
      urls: [],
    });
  });

  it("refuses to run where no folder has a definition file", async () => {
    const result = await run();

    expect(result).toEqual({
      stdout: "",
      stderr: `${errorEnvelope(
        "config",
        "No folder under collections/data_actions/ has a metabase.http-actions.ts: run from the root of the synced repository, or write a folder's definitions first.",
        2,
      )}\n`,
      exitCode: 2,
      sent: [],
      urls: [],
    });
  });
});
