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
const GENERATE_SERVICE_URL = `${SERVER_URL}/api/ee/http-action/generate-service`;

// A server newer than the CLI knows, so HTTP actions are there whatever the CLI's known range.
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);
const SERVER = probeAt(SERVER_MAJOR, { "data-apps": true });
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const ENTITY_ID = "cRmSeRvIcE0ExAmPlE0x1";

const HAND_WRITTEN = `name: CRM
entity_id: ${ENTITY_ID}
request: { url: "https://crm.example.com/api/v2" }   # the CRM's REST API
`;

const GENERATED = {
  path: "services/crm.yaml",
  contents: `entity_id: ${ENTITY_ID}
name: CRM
request:
  url: https://crm.example.com/api/v2
serdes/meta:
- model: HttpService
`,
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
  mkdirSync(join(root, "services"), { recursive: true });
  for (const name of ["URL", "API_KEY", "PROFILE"]) {
    delete process.env[`MB_${name}`];
    delete process.env[`METABASE_${name}`];
  }
  previousExitCode = process.exitCode;
  process.exitCode = 0;
  await seedProbedProfile("default", SERVER, { url: SERVER_URL, apiKey: "secret-key" });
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

function serviceFile(name: string, text: string): string {
  const path = join(root, "services", name);
  writeFileSync(path, text);
  return path;
}

function serviceFiles(): Record<string, string> {
  const dir = join(root, "services");
  return Object.fromEntries(
    readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), "utf8")]),
  );
}

describe("http-service generate", () => {
  it("writes the file Metabase generates in place of the given one, and says where", async () => {
    const source = serviceFile("crm_service.yaml", HAND_WRITTEN);

    const result = await run([source], [jsonResponse(GENERATED)]);

    expect(result).toEqual({
      stdout: `Wrote services/crm.yaml in place of ${join("services", "crm_service.yaml")}.\n`,
      stderr: NEWER_NOTICE,
      exitCode: 0,
      sent: [{ contents: HAND_WRITTEN }],
      urls: [GENERATE_SERVICE_URL],
    });
    expect(serviceFiles()).toEqual({ "crm.yaml": GENERATED.contents });
  });

  it("names only the file when Metabase writes it at the path it has", async () => {
    serviceFile("crm.yaml", HAND_WRITTEN);

    const result = await run([join("services", "crm.yaml")], [jsonResponse(GENERATED)]);

    expect(result.stdout).toBe("Wrote services/crm.yaml.\n");
    expect(serviceFiles()).toEqual({ "crm.yaml": GENERATED.contents });
  });

  it("renames a file whose name differs only in case, also on a disk that ignores case", async () => {
    const source = serviceFile("CRM.yaml", HAND_WRITTEN);

    const result = await run([source], [jsonResponse(GENERATED)]);

    expect(result.stdout).toBe(
      `Wrote services/crm.yaml in place of ${join("services", "CRM.yaml")}.\n`,
    );
    expect(serviceFiles()).toEqual({ "crm.yaml": GENERATED.contents });
  });

  it("passes on a change Metabase refuses, naming the actions it would break, and changes nothing", async () => {
    const source = serviceFile("crm.yaml", HAND_WRITTEN);
    const refusal =
      "This change to the service breaks the HTTP actions that call it: crmContacts (CoNtAcTs0EnTiTy0Id012): a cached action must use GET.";

    const result = await run(
      [source],
      [jsonResponse({ message: refusal }, 400), probeResponse(createServerProfile(SERVER))],
    );

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}${errorEnvelope("http", refusal, 1)}\n`,
      exitCode: 1,
      // the client reads the server's profile to tell a refusal from a missing feature
      sent: [{ contents: HAND_WRITTEN }, null],
      urls: [GENERATE_SERVICE_URL, `${SERVER_URL}${PROBE_PATH}`],
    });
    expect(serviceFiles()).toEqual({ "crm.yaml": HAND_WRITTEN });
  });

  it("refuses to write over another service's file, and changes nothing", async () => {
    const source = serviceFile("crm_service.yaml", HAND_WRITTEN);
    const other = "name: crm\nentity_id: OtHeRsErViCe0EnTiTy01\n";
    serviceFile("crm.yaml", other);

    const result = await run([source], [jsonResponse(GENERATED)]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${NEWER_NOTICE}${errorEnvelope(
        "config",
        "services/crm.yaml holds another service (entity ID OtHeRsErViCe0EnTiTy01): rename this service, or remove that file if its service is gone",
        2,
      )}\n`,
      exitCode: 2,
      sent: [{ contents: HAND_WRITTEN }],
      urls: [GENERATE_SERVICE_URL],
    });
    expect(serviceFiles()).toEqual({ "crm.yaml": other, "crm_service.yaml": HAND_WRITTEN });
  });

  it("refuses a file outside the repository's root before any call", async () => {
    const outside = join(home.path, "crm.yaml");
    writeFileSync(outside, HAND_WRITTEN);

    const result = await run([outside], [jsonResponse(GENERATED)]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${errorEnvelope(
        "config",
        `${outside} is outside ${root}: run this from the root of the synced repository`,
        2,
      )}\n`,
      exitCode: 2,
      sent: [],
      urls: [],
    });
    expect(readFileSync(outside, "utf8")).toBe(HAND_WRITTEN);
    expect(serviceFiles()).toEqual({});
  });

  it("refuses stdin, as it writes the file back, without calling Metabase", async () => {
    const result = await run(["-"]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${errorEnvelope("config", "give the service file's path: generate writes the file back", 2)}\n`,
      exitCode: 2,
      sent: [],
      urls: [],
    });
  });
});
