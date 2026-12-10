import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
} from "@metabase/client/testing/fetch-capture";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";
import { PROBE_PATH } from "@metabase/client/version/probe";

import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../../core/auth/temp-config-home";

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
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const HAND_WRITTEN = `name: linearProjects
entity_id: IwaI5-PYmhsiVnX69YEH2
type: http_action
http_action:   # a page of projects, from Linear's service
  service: 912P1K0v8o8pu4tx42FtX
  request: { method: POST, body: { type: graphql, query: "query { projects { nodes { id } } }" } }
`;

const ACTION_DIR = ["collections", "data_actions", "linear_projects"];

const GENERATED = {
  path: "collections/data_actions/linear_projects/linearprojects.yaml",
  contents: `entity_id: IwaI5-PYmhsiVnX69YEH2
http_action:
  request:
    body:
      query: query { projects { nodes { id } } }
      type: graphql
    method: POST
  service: 912P1K0v8o8pu4tx42FtX
name: linearProjects
type: http_action
serdes/meta:
- model: Action
`,
  status: { status: "ok", reasons: [] },
};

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

beforeEach(async () => {
  hoisted.store.clear();
  home = setupTempConfigHome();
  root = join(home.path, "repo");
  mkdirSync(join(root, ...ACTION_DIR), { recursive: true });
  for (const name of ["URL", "API_KEY", "PROFILE"]) {
    delete process.env[`MB_${name}`];
    delete process.env[`METABASE_${name}`];
  }
  previousExitCode = process.exitCode;
  process.exitCode = 0;
  await seedProbedProfile("default", probeAt(SERVER_MAJOR, { "data-apps": true }), {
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

async function run(args: string[], script: FetchScript = []): Promise<CliRun> {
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
    await runCommand(generateCommand, { rawArgs: args });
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

function actionFile(name: string, text: string): string {
  const path = join(root, ...ACTION_DIR, name);
  writeFileSync(path, text);
  return path;
}

function actionFiles(): Record<string, string> {
  const dir = join(root, ...ACTION_DIR);
  return Object.fromEntries(
    readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), "utf8")]),
  );
}

describe("http-action generate", () => {
  it("writes the file Metabase generates in place of the given one, and says where", async () => {
    const source = actionFile("linear_projects.yaml", HAND_WRITTEN);

    const result = await run([source], [jsonResponse(GENERATED)]);

    expect(result).toEqual({
      stdout:
        "Wrote collections/data_actions/linear_projects/linearprojects.yaml in place of collections/data_actions/linear_projects/linear_projects.yaml.\nIt can run on this instance.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      sent: [{ contents: HAND_WRITTEN }],
      urls: [GENERATE_URL],
    });
    expect(actionFiles()).toEqual({ "linearprojects.yaml": GENERATED.contents });
  });

  it("names only the file when Metabase writes it at the path it has", async () => {
    const source = actionFile("linearprojects.yaml", HAND_WRITTEN);

    const result = await run([source], [jsonResponse(GENERATED)]);

    expect(result.stdout).toBe(
      "Wrote collections/data_actions/linear_projects/linearprojects.yaml.\nIt can run on this instance.\n",
    );
    expect(actionFiles()).toEqual({ "linearprojects.yaml": GENERATED.contents });
  });

  it("names the values the action uses that have no value on the instance, and still writes the file", async () => {
    const source = actionFile("linearprojects.yaml", HAND_WRITTEN);
    const needsSetup = {
      ...GENERATED,
      status: {
        status: "needs-setup",
        reasons: [
          "These secrets aren't set: linear_api_key.",
          "These variables aren't set: linear_api_url.",
        ],
      },
    };

    const result = await run([source], [jsonResponse(needsSetup)]);

    expect(result).toEqual({
      stdout:
        "Wrote collections/data_actions/linear_projects/linearprojects.yaml.\nIt needs setup to run on this instance. These secrets aren't set: linear_api_key. These variables aren't set: linear_api_url.\n",
      stderr: NEWER_NOTICE,
      exitCode: 0,
      sent: [{ contents: HAND_WRITTEN }],
      urls: [GENERATE_URL],
    });
    expect(actionFiles()).toEqual({ "linearprojects.yaml": GENERATED.contents });
  });

  it("says why an action can't run on the instance", async () => {
    const source = actionFile("linearprojects.yaml", HAND_WRITTEN);
    const broken = {
      ...GENERATED,
      status: { status: "broken", reasons: ["The service of this HTTP action is missing."] },
    };

    const result = await run([source], [jsonResponse(broken)]);

    expect(result.stdout).toBe(
      "Wrote collections/data_actions/linear_projects/linearprojects.yaml.\nIt can't run on this instance. The service of this HTTP action is missing.\n",
    );
  });

  it("reports a file Metabase refuses with its message, and changes nothing", async () => {
    const source = actionFile("linear_projects.yaml", HAND_WRITTEN);

    const result = await run(
      [source],
      [jsonResponse({ message: "An HTTP action file has no colection_id." }, 400)],
    );

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}${errorEnvelope("http", "An HTTP action file has no colection_id.", 1)}\n`,
      exitCode: 1,
      // the client reads the server's profile to tell a refusal from a missing feature
      sent: [{ contents: HAND_WRITTEN }, null],
      urls: [GENERATE_URL, `${SERVER_URL}${PROBE_PATH}`],
    });
    expect(actionFiles()).toEqual({ "linear_projects.yaml": HAND_WRITTEN });
  });

  it("refuses stdin, as it writes the file back, without calling Metabase", async () => {
    const result = await run(["-"]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${errorEnvelope("config", "give the action file's path: generate writes the file back", 2)}\n`,
      exitCode: 2,
      sent: [],
      urls: [],
    });
  });
});
