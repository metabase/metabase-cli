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

const REQUEST_DISCOUNT = {
  entity_id: "ReQuEsTdIsCoUnT0EnTi1",
  name: "requestDiscount",
  type: "http_action",
  http_action: {
    service: "CrMsErViCe0EnTiTy0123",
    request: { method: "POST", path: "/discounts" },
  },
};

const OK = { status: "ok", reasons: [] };

const REQUEST_DISCOUNT_FILE = {
  path: "requestdiscount.yaml",
  contents: `collection_id: ${COLLECTION_ID}\nentity_id: ReQuEsTdIsCoUnT0EnTi1\nname: requestDiscount\ntype: http_action\nserdes/meta:\n- model: Action\n`,
  status: OK,
};

const OLD_ACTION_TEXT =
  "entity_id: OlDaCtIoN0EnTiTy012345\nname: oldAction\nserdes/meta:\n- model: Action\n";
const CARD_TEXT = "entity_id: OrDeRsCaRd0EnTiTy01234\nname: Orders\nserdes/meta:\n- model: Card\n";

const ACTIONS_URL = `${SERVER_URL}/api/ee/apps/generate/actions`;
const HTTP_ACTIONS_URL = `${SERVER_URL}/api/ee/apps/generate/http-actions`;

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
  sent: unknown[];
  urls: string[];
}

let home: TempConfigHome;
let root: string;
let previousCwd: string;
let previousExitCode: typeof process.exitCode;

function writeHttpActions(exports: Record<string, object>): void {
  write(
    join("data_apps", "ops", "src", "metabase.http-actions.ts"),
    Object.entries(exports)
      .map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};\n`)
      .join(""),
  );
}

function collectionFiles(): Record<string, string> {
  const dir = join(root, dataAppCollectionDir("ops"));
  return Object.fromEntries(
    readdirSync(dir).map((name) => [name, readFileSync(join(dir, name), "utf8")]),
  );
}

function errorEnvelope(category: string, message: string, exitCode: number): string {
  return JSON.stringify({ ok: false, error: { category, message, exitCode } });
}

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
  process.chdir(previousCwd);
  home.cleanup();
  process.exitCode = previousExitCode;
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
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  const sent = capture.calls.map((call) =>
    typeof call.body === "string"
      ? parseJson(call.body, z.unknown(), { source: "request" })
      : call.body,
  );
  return { stdout, stderr, exitCode, sent, urls: capture.calls.map((call) => call.url) };
}

describe("data-app generate-actions", () => {
  it("writes the app's table and HTTP actions into its collection", async () => {
    writeHttpActions({ requestDiscount: REQUEST_DISCOUNT });
    write(join(dataAppCollectionDir("ops"), "oldaction.yaml"), OLD_ACTION_TEXT);
    write(join(dataAppCollectionDir("ops"), "orders.yaml"), CARD_TEXT);

    const result = await run([
      jsonResponse([CREATE_ORDER_FILE]),
      jsonResponse([REQUEST_DISCOUNT_FILE]),
    ]);

    expect(result).toEqual({
      stdout: `Wrote 2 actions of data app ops to ${dataAppCollectionDir("ops")}.\n`,
      stderr: NEWER_NOTICE,
      exitCode: 0,
      sent: [
        { collection: COLLECTION_ID, actions: { createOrder: CREATE_ORDER } },
        { collection: COLLECTION_ID, actions: { requestDiscount: REQUEST_DISCOUNT } },
      ],
      urls: [ACTIONS_URL, HTTP_ACTIONS_URL],
    });
    expect(collectionFiles()).toEqual({
      "createorder.yaml": CREATE_ORDER_FILE.contents,
      "orders.yaml": CARD_TEXT,
      "requestdiscount.yaml": REQUEST_DISCOUNT_FILE.contents,
    });
    expect(readFileSync(join(root, MANIFEST), "utf8")).toBe(MANIFEST_TEXT);
  });

  it("writes nothing when Metabase refuses a definition", async () => {
    writeHttpActions({ requestDiscount: REQUEST_DISCOUNT });
    write(join(dataAppCollectionDir("ops"), "oldaction.yaml"), OLD_ACTION_TEXT);
    const before = collectionFiles();

    const result = await run([
      jsonResponse([CREATE_ORDER_FILE]),
      jsonResponse(
        {
          message:
            "These HTTP action definitions are invalid: requestDiscount: The service of this HTTP action is missing.",
          errors: { requestDiscount: "The service of this HTTP action is missing." },
        },
        400,
      ),
    ]);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("requestDiscount: The service of this HTTP action is missing.");
    expect(collectionFiles()).toEqual(before);
  });

  it("refuses a file two actions share", async () => {
    writeHttpActions({ requestDiscount: REQUEST_DISCOUNT });
    write(join(dataAppCollectionDir("ops"), "oldaction.yaml"), OLD_ACTION_TEXT);
    const before = collectionFiles();

    const result = await run([
      jsonResponse([CREATE_ORDER_FILE]),
      jsonResponse([{ ...REQUEST_DISCOUNT_FILE, path: "createorder.yaml" }]),
    ]);

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("createorder.yaml");
    expect(collectionFiles()).toEqual(before);
  });

  it("refuses two actions with one entity id, of either kind, before asking Metabase", async () => {
    writeHttpActions({
      requestDiscount: { ...REQUEST_DISCOUNT, entity_id: CREATE_ORDER.entityId },
    });
    write(join(dataAppCollectionDir("ops"), "oldaction.yaml"), OLD_ACTION_TEXT);
    const before = collectionFiles();

    const result = await run([]);

    expect(result).toEqual({
      stdout: "",
      stderr: `${errorEnvelope(
        "config",
        `createOrder and requestDiscount have the same entity id, ${CREATE_ORDER.entityId}, and an import would keep only one of them: give one a new entity id.`,
        2,
      )}\n`,
      exitCode: 2,
      sent: [],
      urls: [],
    });
    expect(collectionFiles()).toEqual(before);
  });

  it("exits 1 after writing when an HTTP action needs setup", async () => {
    writeHttpActions({ requestDiscount: REQUEST_DISCOUNT });
    const needsSetup = {
      status: "needs-setup",
      reasons: [
        "These secrets aren't set: crm_api_token.",
        "These variables aren't set: crm_base_url.",
      ],
    };

    const result = await run([
      jsonResponse([CREATE_ORDER_FILE]),
      jsonResponse([{ ...REQUEST_DISCOUNT_FILE, status: needsSetup }]),
    ]);

    const written = join(dataAppCollectionDir("ops"), "requestdiscount.yaml");
    expect(result).toMatchObject({
      stdout: `Wrote 2 actions of data app ops to ${dataAppCollectionDir("ops")}.\n${written}: It needs setup to run on this instance. These secrets aren't set: crm_api_token. These variables aren't set: crm_base_url.\n`,
      stderr: `${NEWER_NOTICE}${errorEnvelope("failed", "1 action isn't ready to run on this instance", 1)}\n`,
      exitCode: 1,
    });
    expect(Object.keys(collectionFiles())).toEqual(["createorder.yaml", "requestdiscount.yaml"]);
  });

  it("calls no HTTP action endpoint for an app without HTTP actions", async () => {
    const result = await run([jsonResponse([CREATE_ORDER_FILE])]);

    expect(result).toEqual({
      stdout: `Wrote 1 actions of data app ops to ${dataAppCollectionDir("ops")}.\n`,
      stderr: NEWER_NOTICE,
      exitCode: 0,
      sent: [{ collection: COLLECTION_ID, actions: { createOrder: CREATE_ORDER } }],
      urls: [ACTIONS_URL],
    });
    expect(readFileSync(join(root, MANIFEST), "utf8")).toBe(MANIFEST_TEXT);
  });
});
