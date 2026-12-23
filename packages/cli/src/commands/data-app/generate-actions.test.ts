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
  textResponse,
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
    const capture = serve([probeResponse(liveServerAt(67)), textResponse(contents)]);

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
      textResponse("export {};\n"),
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

  describe("the shared actions the app lists in allowed_actions", () => {
    const REQUEST_DISCOUNT_FILE = [
      "name: requestDiscount",
      "entity_id: RequestDiscountAction",
      "type: http_action",
      "http_action:",
      "  service: crmservicehttpaction1",
      "  parameters:",
      "    - slug: deal_id",
      "      type: integer",
      "      required: true",
      "  request:",
      "    method: POST",
      "    path: /deals/{{params.deal_id}}/discounts",
      "serdes/meta:",
      "  - model: Action",
      "",
    ].join("\n");

    function listActions(...entityIds: string[]): void {
      put(
        "data_apps/sales/data_app.yaml",
        [
          "allowed_actions:",
          ...entityIds.map((entityId) => `  - action_id: ${entityId}`),
          `collection: ${APP_COLLECTION}`,
          "",
        ].join("\n"),
      );
    }

    it("sends a listed HTTP action from its file under collections/data_actions/", async () => {
      await seedProbedProfile("default", probeAt(67, DATA_APPS_TOKEN), TARGET);
      listActions("RequestDiscountAction");
      put("collections/data_actions/crm/requestdiscount.yaml", REQUEST_DISCOUNT_FILE);
      const capture = serve([probeResponse(liveServerAt(67)), textResponse("export {};\n")]);

      await runCommand(generateActionsCommand, { rawArgs: ["sales", "--json"] });

      expect(process.exitCode).toBe(0);
      expect(parseJson(String(capture.calls.at(-1)?.body), z.unknown())).toEqual({
        actions: [
          {
            name: "requestDiscount",
            entity_id: "RequestDiscountAction",
            type: "http_action",
            http_action: {
              service: "crmservicehttpaction1",
              parameters: [{ slug: "deal_id", type: "integer", required: true }],
              request: { method: "POST", path: "/deals/{{params.deal_id}}/discounts" },
            },
          },
        ],
      });
    });

    it("sends a listed implicit action with its table resolved, as one of the app's own", async () => {
      await seedProbedProfile("default", probeAt(67, DATA_APPS_TOKEN), TARGET);
      listActions("RefundOrderAction0000");
      put(
        "collections/data_actions/shop/refund_order.yaml",
        [
          "name: refund_order",
          "entity_id: RefundOrderAction0000",
          "type: implicit",
          "implicit:",
          "  - kind: row/update",
          "    table_id: [Sample, PUBLIC, ORDERS]",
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
        textResponse("export {};\n"),
      ]);

      await runCommand(generateActionsCommand, { rawArgs: ["sales", "--json"] });

      expect(process.exitCode).toBe(0);
      expect(parseJson(String(capture.calls.at(-1)?.body), z.unknown())).toEqual({
        actions: [
          {
            name: "refund_order",
            entity_id: "RefundOrderAction0000",
            kind: "row/update",
            table_id: 42,
          },
        ],
      });
    });

    it.each([
      ["no collections/data_actions/ folder", null],
      ["a collections/data_actions/ folder of other actions", REQUEST_DISCOUNT_FILE],
    ])("refuses a listed entity ID that no file has, with %s", async (_label, otherFile) => {
      await seedProbedProfile("default", probeAt(67, DATA_APPS_TOKEN), TARGET);
      listActions("MissingAction00000000");
      if (otherFile !== null) {
        put("collections/data_actions/crm/requestdiscount.yaml", otherFile);
      }
      const capture = serve([probeResponse(liveServerAt(67))]);

      await runCommand(generateActionsCommand, { rawArgs: ["sales", "--json"] });

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(
        "data_apps/sales/data_app.yaml lists the action MissingAction00000000, which no file under collections/data_actions/ holds",
      );
      expect(capture.calls.map((call) => call.url)).toEqual([`${TARGET.url}${PROBE_PATH}`]);
    });

    it("refuses a listed action of a type the app can't declare, naming it, before calling the instance", async () => {
      await seedProbedProfile("default", probeAt(67, DATA_APPS_TOKEN), TARGET);
      listActions("RenameOrderAction0000");
      put(
        "collections/data_actions/shop/rename_order.yaml",
        [
          "name: rename_order",
          "entity_id: RenameOrderAction0000",
          "type: query",
          "serdes/meta:",
          "  - model: Action",
          "",
        ].join("\n"),
      );
      const capture = serve([probeResponse(liveServerAt(67))]);

      await runCommand(generateActionsCommand, { rawArgs: ["sales", "--json"] });

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toBe(
        "data_apps/sales/data_app.yaml lists the query action rename_order (collections/data_actions/shop/rename_order.yaml): only implicit and HTTP actions are declared",
      );
      expect(capture.calls.map((call) => call.url)).toEqual([`${TARGET.url}${PROBE_PATH}`]);
    });

    it("refuses a listed HTTP action file by the key its schema refuses", async () => {
      await seedProbedProfile("default", probeAt(67, DATA_APPS_TOKEN), TARGET);
      listActions("RequestDiscountAction");
      put(
        "collections/data_actions/crm/requestdiscount.yaml",
        REQUEST_DISCOUNT_FILE.replace("http_action:", "http_actions:"),
      );
      const capture = serve([probeResponse(liveServerAt(67))]);

      await runCommand(generateActionsCommand, { rawArgs: ["sales", "--json"] });

      expect(process.exitCode).toBe(1);
      expect(errorMessageOf(stderr)).toBe(
        [
          "collections/data_actions/crm/requestdiscount.yaml: value did not match expected schema",
          "  /http_action: Invalid input: expected record, received undefined",
        ].join("\n"),
      );
      expect(capture.calls.map((call) => call.url)).toEqual([`${TARGET.url}${PROBE_PATH}`]);
    });

    it("refuses an own and a listed action whose names give one export", async () => {
      await seedProbedProfile("default", probeAt(67, DATA_APPS_TOKEN), TARGET);
      listActions("RequestDiscountAction");
      put("collections/data_actions/crm/requestdiscount.yaml", REQUEST_DISCOUNT_FILE);
      put(
        "collections/data_apps/data_app__sales/request_discount.yaml",
        [
          "name: request discount",
          "entity_id: OwnDiscountAction0000",
          `collection_id: ${APP_COLLECTION}`,
          "type: implicit",
          "implicit:",
          "  - kind: row/create",
          "    table_id: [Sample, PUBLIC, ORDERS]",
          "serdes/meta:",
          "  - model: Action",
          "",
        ].join("\n"),
      );
      serve([probeResponse(liveServerAt(67))]);

      await runCommand(generateActionsCommand, { rawArgs: ["sales", "--json"] });

      expect(process.exitCode).toBe(2);
      expect(errorMessageOf(stderr)).toContain("would both be exported as `requestDiscount`");
    });
  });
});
