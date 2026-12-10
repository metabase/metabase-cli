import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  captureFetch,
  type FetchScript,
  jsonResponse,
} from "@metabase/client/testing/fetch-capture";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";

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

const { default: generateSchemaCommand } = await import("./generate-schema");

const SERVER_URL = "http://mb.example.com";
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const SCHEMA = "export const schema = {} as const;\n";

interface CliRun {
  stdout: string;
  stderr: string;
  urls: string[];
}

let home: TempConfigHome;
let root: string;
let previousCwd: string;

beforeEach(async () => {
  hoisted.store.clear();
  home = setupTempConfigHome();
  root = join(home.path, "repo");
  mkdirSync(join(root, "data_apps", "sales-overview"), { recursive: true });
  // The data-app commands read and write paths relative to the working directory.
  previousCwd = process.cwd();
  process.chdir(root);
  for (const name of ["URL", "API_KEY", "PROFILE"]) {
    delete process.env[`MB_${name}`];
    delete process.env[`METABASE_${name}`];
  }
  await seedProbedProfile("default", probeAt(SERVER_MAJOR, { "data-apps": true }), {
    url: SERVER_URL,
    apiKey: "secret-key",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  process.chdir(previousCwd);
  home.cleanup();
});

async function run(args: string[], script: FetchScript): Promise<CliRun> {
  const capture = captureFetch(script);
  vi.stubGlobal("fetch", capture.fetch);
  let stdout = "";
  let stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  try {
    await runCommand(generateSchemaCommand, { rawArgs: args });
  } finally {
    vi.restoreAllMocks();
  }
  return { stdout, stderr, urls: capture.calls.map((call) => call.url) };
}

describe("data-app generate-schema", () => {
  it("asks for the Library's schema alone, whatever HTTP actions the app lists, and writes it", async () => {
    writeFileSync(
      join(root, "data_apps", "sales-overview", "data_app.yaml"),
      "allowed_http_actions:\n- 9aKt2LqWm4XzRb7NcV0pE\nslug: sales-overview\n",
    );

    const result = await run(
      ["sales-overview"],
      [jsonResponse([{ path: "src/metabase.schema.ts", contents: SCHEMA }])],
    );

    expect(result).toEqual({
      stdout: "Wrote data_apps/sales-overview/src/metabase.schema.ts.\n",
      stderr: NEWER_NOTICE,
      urls: [`${SERVER_URL}/api/ee/apps/generate/schema`],
    });
    expect(
      readFileSync(join(root, "data_apps", "sales-overview", "src", "metabase.schema.ts"), "utf8"),
    ).toBe(SCHEMA);
  });
});
