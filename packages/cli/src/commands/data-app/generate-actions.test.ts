import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";
import {
  captureFetch,
  type FetchCapture,
  type FetchScript,
  jsonResponse,
  probeResponse,
} from "@metabase/client/testing/fetch-capture";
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
} from "../../core/auth/temp-config-home";
import generateActionsCommand from "./generate-actions";

const TARGET = { url: "https://mb.example.com", apiKey: "secret-key" };
const DATA_APPS_TOKEN = { "data-apps": true };
const APP_COLLECTION = "AAAAAAAAAAAAAAAAAAAAA";

function liveServerAt(major: number) {
  return createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: `v1.${major}.0`, major, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures: DATA_APPS_TOKEN,
  });
}

const ErrorOutput = z.object({ error: z.object({ message: z.string() }) }).loose();

// The error is the last line; a notice about the saved profile's server may come before it.
function errorMessageOf(stderr: string): string {
  const lines = stderr.trimEnd().split("\n");
  return parseJson(lines.at(-1) ?? "", ErrorOutput).error.message;
}

describe("data-app generate-actions command", () => {
  let home: TempConfigHome;
  let repo: string;
  let previousDir: string;
  let previousExitCode: typeof process.exitCode;
  let stderr: string;

  function put(path: string, text: string): void {
    const file = join(repo, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, "utf8");
  }

  function serve(script: FetchScript): FetchCapture {
    const capture = captureFetch(script);
    vi.stubGlobal("fetch", capture.fetch);
    return capture;
  }

  beforeEach(() => {
    hoisted.store.clear();
    home = setupTempConfigHome();
    for (const name of ["URL", "API_KEY", "PROFILE"]) {
      vi.stubEnv(`MB_${name}`, undefined);
      vi.stubEnv(`METABASE_${name}`, undefined);
    }
    repo = mkdtempSync(join(tmpdir(), "mb-data-app-repo-"));
    put("data_apps/sales/data_app.yaml", `collection: ${APP_COLLECTION}\n`);
    previousDir = process.cwd();
    process.chdir(repo);
    previousExitCode = process.exitCode;
    process.exitCode = 0;
    stderr = "";
    vi.spyOn(process.stdout, "write").mockReturnValue(true);
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr += String(chunk);
      return true;
    });
  });

  afterEach(() => {
    process.chdir(previousDir);
    rmSync(repo, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    home.cleanup();
    process.exitCode = previousExitCode;
  });

  it("loads the app's action exports on a server that generates from them, whatever the saved profile says", async () => {
    await seedProbedProfile("default", probeAt(67, DATA_APPS_TOKEN), TARGET);
    const capture = serve([probeResponse(liveServerAt(66))]);

    await runCommand(generateActionsCommand, { rawArgs: ["sales", "--json"] });

    expect(process.exitCode).toBe(2);
    expect(errorMessageOf(stderr)).toContain(
      "could not load data_apps/sales/src/metabase.actions.ts (run `npm install` there first)",
    );
    expect(capture.calls.map((call) => call.url)).toEqual([`${TARGET.url}${PROBE_PATH}`]);
  });

  it("generates from the app's action files on a server that generates from them, whatever the saved profile says", async () => {
    await seedProbedProfile("default", probeAt(66, DATA_APPS_TOKEN), TARGET);
    const contents = "export {};\n";
    const capture = serve([
      probeResponse(liveServerAt(67)),
      jsonResponse({ path: "src/metabase.actions.ts", contents }),
    ]);

    await runCommand(generateActionsCommand, { rawArgs: ["sales", "--json"] });

    expect(process.exitCode).toBe(0);
    expect(readFileSync(join(repo, "data_apps/sales/src/metabase.actions.ts"), "utf8")).toBe(
      contents,
    );
    expect(capture.calls.map((call) => [call.url, call.body])).toEqual([
      [`${TARGET.url}${PROBE_PATH}`, null],
      [`${TARGET.url}/api/ee/apps/generate/actions`, JSON.stringify({ actions: [] })],
    ]);
  });

  it("sends each action's form settings, which leave a hidden field out of its parameters", async () => {
    await seedProbedProfile("default", probeAt(67, DATA_APPS_TOKEN), TARGET);
    put(
      "collections/data_apps/data_app__sales/update_order.yaml",
      [
        "name: update_order",
        "entity_id: UpdateOrderAction0000",
        `collection_id: ${APP_COLLECTION}`,
        "type: implicit",
        "implicit:",
        "  - kind: row/update",
        "    table_id: [Sample, PUBLIC, ORDERS]",
        "visualization_settings:",
        "  fields:",
        "    status:",
        "      id: status",
        "      hidden: true",
        "serdes/meta:",
        "  - model: Action",
        "",
      ].join("\n"),
    );
    const capture = serve([
      probeResponse(liveServerAt(67)),
      jsonResponse({
        query: {
          "lib/type": "mbql/query",
          database: 1,
          stages: [{ "lib/type": "mbql.stage/mbql", "source-table": 42 }],
        },
      }),
      jsonResponse({ path: "src/metabase.actions.ts", contents: "export {};\n" }),
    ]);

    await runCommand(generateActionsCommand, { rawArgs: ["sales", "--json"] });

    expect(process.exitCode).toBe(0);
    expect(capture.calls.at(-1)?.body).toBe(
      JSON.stringify({
        actions: [
          {
            name: "update_order",
            entity_id: "UpdateOrderAction0000",
            kind: "row/update",
            table_id: 42,
            visualization_settings: { fields: { status: { id: "status", hidden: true } } },
          },
        ],
      }),
    );
  });
});
