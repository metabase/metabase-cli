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
} from "@metabase/client/testing/fetch-capture";
import { KNOWN_RANGE } from "@metabase/client/version/known-range";

import {
  probeAt,
  seedProbedProfile,
  setupTempConfigHome,
  type TempConfigHome,
} from "../../core/auth/temp-config-home";
import { dataAppCollectionDir } from "../../runtime/data-app-project";
import { installDataAppVite } from "../../runtime/temp-data-app-vite";

const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../../core/auth/keyring-mock");
  return createKeyringMockModule(hoisted);
});

const { default: generateActionsCommand } = await import("./generate-actions");

const SERVER_URL = "http://mb.example.com";
const SERVER_MAJOR = Math.max(KNOWN_RANGE.max + 1, 67);
const NEWER_NOTICE = `Metabase v0.${SERVER_MAJOR}.0 is newer than this CLI supports (up to v${KNOWN_RANGE.max}); commands run as if it were v${KNOWN_RANGE.max + 1}. Run \`mb upgrade\` for a newer CLI.\n`;

const COLLECTION_ID = "OpScOlLeCtIoN0EnTiTy1";
const MANIFEST = join("data_apps", "ops", "data_app.yaml");

const MANIFEST_TEXT = `allowed_hosts: []
collection: ${COLLECTION_ID}
entity_id: OpSdAtAaPp0EnTiTy0123
name: ops
path: dist/index.js
slug: ops
version: 1
serdes/meta:
- model: DataApp
`;

const CREATE_ORDER = { entityId: "CrEaTeOrDeR0EnTiTy012", kind: "row/create", table: { id: 7 } };

const CREATE_ORDER_FILE = {
  path: "createorder.yaml",
  contents: "entity_id: CrEaTeOrDeR0EnTiTy012\nname: createOrder\ntype: implicit\n",
};

interface CliRun {
  stdout: string;
  stderr: string;
  sent: unknown[];
  urls: string[];
}

let home: TempConfigHome;
let root: string;
let previousCwd: string;

function write(path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

beforeEach(async () => {
  hoisted.store.clear();
  home = setupTempConfigHome();
  root = join(home.path, "repo");
  installDataAppVite(join(root, "data_apps", "ops"));
  write(MANIFEST, MANIFEST_TEXT);
  write(
    join("data_apps", "ops", "src", "metabase.actions.ts"),
    `export const createOrder = ${JSON.stringify(CREATE_ORDER)};\n`,
  );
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

async function run(script: FetchScript): Promise<CliRun> {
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
    await runCommand(generateActionsCommand, { rawArgs: ["ops"] });
  } finally {
    vi.restoreAllMocks();
  }
  const sent = capture.calls.map((call) =>
    typeof call.body === "string"
      ? parseJson(call.body, z.unknown(), { source: "request" })
      : call.body,
  );
  return { stdout, stderr, sent, urls: capture.calls.map((call) => call.url) };
}

describe("data-app generate-actions", () => {
  it("writes the app's actions and lists the HTTP actions its src/metabase.http-actions.ts exports in its data_app.yaml", async () => {
    write(
      join("collections", "data_actions", "github", "metabase.http-actions.ts"),
      'export const githubLatestRelease = { type: "http_action", entity_id: "_PzCVPrBRuQQGv2a9yWLQ" };\n',
    );
    write(
      join("collections", "data_actions", "metabase.http-actions.ts"),
      'export const postMessage = { type: "http_action", entity_id: "PoStMeSsAgE0EnTiTy012" };\n',
    );
    write(
      join("data_apps", "ops", "src", "metabase.http-actions.ts"),
      [
        'export { githubLatestRelease } from "../../../collections/data_actions/github/metabase.http-actions";',
        'export { postMessage } from "../../../collections/data_actions/metabase.http-actions";',
        "",
      ].join("\n"),
    );

    const result = await run([jsonResponse([CREATE_ORDER_FILE])]);

    expect(result).toEqual({
      stdout: `Wrote 1 actions of data app ops to ${dataAppCollectionDir("ops")}.\nListed 2 HTTP actions in ${MANIFEST}.\n`,
      stderr: NEWER_NOTICE,
      sent: [{ collection: COLLECTION_ID, actions: { createOrder: CREATE_ORDER } }],
      urls: [`${SERVER_URL}/api/ee/apps/generate/actions`],
    });
    expect(readFileSync(join(root, MANIFEST), "utf8")).toBe(
      MANIFEST_TEXT.replace(
        "allowed_hosts: []\n",
        "allowed_hosts: []\nallowed_http_actions:\n- PoStMeSsAgE0EnTiTy012\n- _PzCVPrBRuQQGv2a9yWLQ\n",
      ),
    );
    expect(readdirSync(join(root, dataAppCollectionDir("ops")))).toEqual(["createorder.yaml"]);
  });

  it("leaves the HTTP actions an app made before src/metabase.http-actions.ts lists as they are", async () => {
    const listed = MANIFEST_TEXT.replace(
      "allowed_hosts: []\n",
      "allowed_hosts: []\nallowed_http_actions:\n- _PzCVPrBRuQQGv2a9yWLQ\n",
    );
    write(MANIFEST, listed);

    const result = await run([jsonResponse([CREATE_ORDER_FILE])]);

    expect(result.stdout).toBe(
      `Wrote 1 actions of data app ops to ${dataAppCollectionDir("ops")}.\n`,
    );
    expect(readFileSync(join(root, MANIFEST), "utf8")).toBe(listed);
  });
});
