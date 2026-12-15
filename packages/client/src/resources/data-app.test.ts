import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
import type { DataAppGenerateActionsInput, DataAppGenerateQueriesInput } from "../domain/data-app";
import { ResponseShapeError } from "../errors";
import type { ClientCredentials } from "../http/transport";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
  premiumRefusalResponse,
  probeResponse,
  routeMissingResponse,
  TEST_USER_AGENT,
  thrownBy,
} from "../testing/fetch-capture";
import { CapabilityError } from "../version/capability-error";
import { PROBE_PATH } from "../version/probe";
import { createServerProfile, type ServerProfile } from "../version/profile";

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com/metabase",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const APP = {
  id: 4,
  slug: "sales-overview",
  name: "Sales overview",
  description: null,
  version: 1,
  outdated: false,
  bundle_path: "dist/index.js",
  enabled: false,
  allowed_hosts: [],
  resource_collection_id: 12,
  bundle_hash: null,
  created_at: "2026-01-02T03:04:05.678Z",
  updated_at: "2026-01-02T03:04:05.678Z",
};

const SUMMARY = {
  id: 4,
  slug: "sales-overview",
  name: "Sales overview",
  enabled: true,
  outdated: false,
};

const SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.65.0", major: 65, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "data-apps": true },
});

const UNLICENSED_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.65.0", major: 65, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "data-apps": false },
});

const JSON_REQUEST_HEADERS = {
  accept: "application/json",
  "content-type": "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const JSON_READ_HEADERS = {
  accept: "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

function clientOver(responses: FetchScript, server: ServerProfile = SERVER) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server,
  });
  return { mb, capture };
}

describe("data app resource wire requests", () => {
  it("sends the list request without a query string and reads admin and summary entries", async () => {
    const { mb, capture } = clientOver([jsonResponse([APP, SUMMARY])]);

    const result = await mb.dataApp.list();

    expect(result).toEqual({ data: [APP, SUMMARY], total: null });
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/apps",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("refuses an admin answer that is neither a data app nor a summary", async () => {
    const { mb } = clientOver([jsonResponse({ ...APP, resource_collection_id: null })]);

    const error = await thrownBy(() => mb.dataApp.get("sales-overview"));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toBe(
      "On Metabase v1.65.0 the response shape was unexpected:\n  Invalid input",
    );
  });

  it("sends the get request with the slug encoded", async () => {
    const { mb, capture } = clientOver([jsonResponse(SUMMARY)]);

    const result = await mb.dataApp.get("sales/overview");

    expect(result).toEqual(SUMMARY);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/apps/sales%2Foverview",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("reads the bundle as the text the server serves", async () => {
    const bundle = "export default () => ({ component: () => null });";
    const { mb, capture } = clientOver([
      new Response(bundle, { headers: { "content-type": "application/javascript" } }),
    ]);

    const result = await mb.dataApp.getBundle("sales-overview");

    expect(result).toBe(bundle);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/apps/sales-overview/bundle",
        method: "GET",
        headers: { accept: "*/*", "user-agent": TEST_USER_AGENT, "x-api-key": "mb_wire_test_key" },
        body: null,
      },
    ]);
  });

  it("sends an update that enables the app", async () => {
    const { mb, capture } = clientOver([jsonResponse({ ...APP, enabled: true })]);

    await mb.dataApp.update("sales-overview", { enabled: true });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/apps/sales-overview",
        method: "PUT",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify({ enabled: true }),
      },
    ]);
  });

  it("sends the questions and reads the one generated file", async () => {
    const file = {
      path: "src/metabase.queries.ts",
      contents: "export const ordersByMonth = defineQuery({});\n",
    };
    const { mb, capture } = clientOver([jsonResponse(file)]);
    const body = {
      queries: [
        {
          name: "ordersByMonth",
          entity_id: "BBBBBBBBBBBBBBBBBBBBB",
          query: {
            "lib/type": "mbql/query",
            database: 1,
            stages: [{ "lib/type": "mbql.stage/mbql", "source-table": 2 }],
          },
        },
      ],
    } satisfies DataAppGenerateQueriesInput;

    const result = await mb.dataApp.generateQueries(body);

    expect(result).toEqual(file);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/apps/generate/queries",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify(body),
      },
    ]);
  });

  it("sends the implicit actions and reads the one generated file", async () => {
    const file = {
      path: "src/metabase.actions.ts",
      contents: "export const updateOrder = defineAction({});\n",
    };
    const { mb, capture } = clientOver([jsonResponse(file)]);
    const body = {
      actions: [
        {
          name: "updateOrder",
          entity_id: "CCCCCCCCCCCCCCCCCCCCC",
          kind: "row/update",
          table_id: 2,
        },
      ],
    } satisfies DataAppGenerateActionsInput;

    const result = await mb.dataApp.generateActions(body);

    expect(result).toEqual(file);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/apps/generate/actions",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify(body),
      },
    ]);
  });

  it("refuses a list of generated files where the one file belongs", async () => {
    const { mb } = clientOver([jsonResponse([{ path: "src/metabase.queries.ts", contents: "" }])]);

    const error = await thrownBy(() => mb.dataApp.generateQueries({ queries: [] }));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toBe(
      "On Metabase v1.65.0 the response shape was unexpected:\n  Invalid input: expected object, received array",
    );
  });

  it("refuses generated questions at another path than the app's queries file", async () => {
    const { mb } = clientOver([jsonResponse({ path: "../../.git/config", contents: "" })]);

    const error = await thrownBy(() => mb.dataApp.generateQueries({ queries: [] }));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toBe(
      'On Metabase v1.65.0 the response shape was unexpected:\n  path: Invalid input: expected "src/metabase.queries.ts"',
    );
  });

  it("refuses generated actions at another path than the app's actions file", async () => {
    const { mb } = clientOver([jsonResponse({ path: "package.json", contents: "{}" })]);

    const error = await thrownBy(() => mb.dataApp.generateActions({ actions: [] }));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toBe(
      'On Metabase v1.65.0 the response shape was unexpected:\n  path: Invalid input: expected "src/metabase.actions.ts"',
    );
  });

  it("explains an unrouted generation as the Metabase release it needs", async () => {
    const { mb, capture } = clientOver([routeMissingResponse(), probeResponse(SERVER)]);

    const error = await thrownBy(() => mb.dataApp.generateActions({ actions: [] }));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v67+ (this server is v1.65.0). Upgrade Metabase to use it.",
      feature: "dataAppGeneratedTypeScript",
      since: 67,
      tokenFeature: "data-apps",
      serverVersion: "v1.65.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/apps/generate/actions",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("explains a premium refusal as the missing data-apps token", async () => {
    const { mb, capture } = clientOver(
      [premiumRefusalResponse("Data apps"), probeResponse(UNLICENSED_SERVER)],
      UNLICENSED_SERVER,
    );

    const error = await thrownBy(() => mb.dataApp.list());

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail:
        "This operation requires the 'data-apps' premium feature (not enabled on this server).",
      feature: "dataApps",
      since: 65,
      tokenFeature: "data-apps",
      serverVersion: "v1.65.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/apps",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });
});
