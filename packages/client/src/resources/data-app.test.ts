import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
import type {
  DataAppActionExportsInput,
  DataAppActionsInput,
  DataAppQueriesInput,
  DataAppQueryExportsInput,
} from "../domain/data-app";
import { ResponseShapeError } from "../errors";
import { HttpError } from "../http/errors";
import type { ClientCredentials } from "../http/transport";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
  premiumRefusalResponse,
  probeResponse,
  routeMissingResponse,
  TEST_USER_AGENT,
  textResponse,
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

const V66_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "data-apps": true },
});

const V67_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "data-apps": true },
});

const QUESTIONS = {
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
} satisfies DataAppQueriesInput;

const QUERY_EXPORTS = {
  collection: "AAAAAAAAAAAAAAAAAAAAA",
  queries: {
    ordersByMonth: {
      entityId: "BBBBBBBBBBBBBBBBBBBBB",
      query: { stages: [{ source: { type: "table", id: 1 } }] },
    },
  },
} satisfies DataAppQueryExportsInput;

const ACTIONS = {
  actions: [
    { name: "updateOrder", entity_id: "CCCCCCCCCCCCCCCCCCCCC", kind: "row/update", table_id: 2 },
  ],
} satisfies DataAppActionsInput;

// An app's own implicit action and a shared HTTP action it lists, as its YAML file holds it.
const ACTIONS_WITH_HTTP = {
  actions: [
    ...ACTIONS.actions,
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
} satisfies DataAppActionsInput;

const ACTION_EXPORTS = {
  collection: "AAAAAAAAAAAAAAAAAAAAA",
  actions: {
    updateOrder: { entityId: "CCCCCCCCCCCCCCCCCCCCC", kind: "row/update", table: { id: 2 } },
  },
} satisfies DataAppActionExportsInput;

const PROBE_URL = `https://mb.example.com/metabase${PROBE_PATH}`;
const GENERATE_QUERIES_URL = "https://mb.example.com/metabase/api/ee/apps/generate/queries";
const GENERATE_ACTIONS_URL = "https://mb.example.com/metabase/api/ee/apps/generate/actions";

const JSON_REQUEST_HEADERS = {
  accept: "application/json",
  "content-type": "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const TEXT_ANSWER_REQUEST_HEADERS = { ...JSON_REQUEST_HEADERS, accept: "text/*" };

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

describe("data app generation from YAML files", () => {
  it("sends the questions and reads the generated file, its text, as the app's queries file", async () => {
    const contents = "export const ordersByMonth = defineQuery({});\n";
    const { mb, capture } = clientOver(
      [probeResponse(V67_SERVER), textResponse(contents)],
      V67_SERVER,
    );

    const result = await mb.dataApp.generateQueries(QUESTIONS);

    expect(result).toEqual({ path: "src/metabase.queries.ts", contents });
    expect(capture.calls.map((call) => call.url)).toEqual([PROBE_URL, GENERATE_QUERIES_URL]);
    expect(capture.calls.at(-1)).toEqual({
      url: GENERATE_QUERIES_URL,
      method: "POST",
      headers: TEXT_ANSWER_REQUEST_HEADERS,
      body: JSON.stringify(QUESTIONS),
    });
  });

  it("sends the implicit actions and reads the generated file, its text, as the app's actions file", async () => {
    const contents = "export const updateOrder = defineAction({});\n";
    const { mb, capture } = clientOver(
      [probeResponse(V67_SERVER), textResponse(contents)],
      V67_SERVER,
    );

    const result = await mb.dataApp.generateActions(ACTIONS);

    expect(result).toEqual({ path: "src/metabase.actions.ts", contents });
    expect(capture.calls.map((call) => call.url)).toEqual([PROBE_URL, GENERATE_ACTIONS_URL]);
    expect(capture.calls.at(-1)).toEqual({
      url: GENERATE_ACTIONS_URL,
      method: "POST",
      headers: TEXT_ANSWER_REQUEST_HEADERS,
      body: JSON.stringify(ACTIONS),
    });
  });

  it("sends an implicit and an HTTP action as their YAML files hold them, and reads the generated file", async () => {
    const contents = "export const requestDiscount = defineHttpAction({});\n";
    const { mb, capture } = clientOver(
      [probeResponse(V67_SERVER), textResponse(contents)],
      V67_SERVER,
    );

    const result = await mb.dataApp.generateActions(ACTIONS_WITH_HTTP);

    expect(result).toEqual({ path: "src/metabase.actions.ts", contents });
    expect(capture.calls).toEqual([
      { url: PROBE_URL, method: "GET", headers: JSON_READ_HEADERS, body: null },
      {
        url: GENERATE_ACTIONS_URL,
        method: "POST",
        headers: TEXT_ANSWER_REQUEST_HEADERS,
        body: JSON.stringify(ACTIONS_WITH_HTTP),
      },
    ]);
  });

  it("refuses an answer that isn't the file's text", async () => {
    const { mb } = clientOver(
      [probeResponse(V67_SERVER), jsonResponse({ path: "src/metabase.queries.ts", contents: "" })],
      V67_SERVER,
    );

    const error = await thrownBy(() => mb.dataApp.generateQueries({ queries: [] }));

    assert(error instanceof HttpError, "expected HttpError");
  });

  it("refuses the questions before the wire on a server that generates from TypeScript", async () => {
    const { mb, capture } = clientOver([probeResponse(V66_SERVER)], V66_SERVER);

    const error = await thrownBy(() => mb.dataApp.generateQueries(QUESTIONS));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
      feature: "dataAppGeneratedTypeScript",
      since: 67,
      tokenFeature: "data-apps",
      serverVersion: "v1.66.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([PROBE_URL]);
  });
});

describe("data app generation from TypeScript", () => {
  it("reads the app's schema file", async () => {
    const files = [{ path: "src/metabase.schema.ts", contents: "export const schema = {};\n" }];
    const { mb, capture } = clientOver([jsonResponse(files)], V66_SERVER);

    const result = await mb.dataApp.generateSchema();

    expect(result).toEqual(files);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/apps/generate/schema",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("explains a newer server's missing schema route as the server being too new", async () => {
    const { mb, capture } = clientOver(
      [routeMissingResponse(), probeResponse(V67_SERVER)],
      V67_SERVER,
    );

    const error = await thrownBy(() => mb.dataApp.generateSchema());

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-new",
      detail:
        "This operation is supported up to Metabase v66 (this server is v1.67.0). This server is too new for it.",
      feature: "dataAppSchemaGeneration",
      since: 65,
      tokenFeature: "data-apps",
      serverVersion: "v1.67.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/apps/generate/schema",
      PROBE_URL,
    ]);
  });

  it("sends the query exports and reads the question files", async () => {
    const files = [{ path: "orders_by_month.yaml", contents: "name: ordersByMonth\n" }];
    const { mb, capture } = clientOver(
      [probeResponse(V66_SERVER), jsonResponse(files)],
      V66_SERVER,
    );

    const result = await mb.dataApp.generateQueries(QUERY_EXPORTS);

    expect(result).toEqual(files);
    expect(capture.calls.map((call) => call.url)).toEqual([PROBE_URL, GENERATE_QUERIES_URL]);
    expect(capture.calls.at(-1)).toEqual({
      url: GENERATE_QUERIES_URL,
      method: "POST",
      headers: JSON_REQUEST_HEADERS,
      body: JSON.stringify(QUERY_EXPORTS),
    });
  });

  it("sends the action exports and reads the action files", async () => {
    const files = [{ path: "update_order.yaml", contents: "name: updateOrder\n" }];
    const { mb, capture } = clientOver(
      [probeResponse(V66_SERVER), jsonResponse(files)],
      V66_SERVER,
    );

    const result = await mb.dataApp.generateActions(ACTION_EXPORTS);

    expect(result).toEqual(files);
    expect(capture.calls.map((call) => call.url)).toEqual([PROBE_URL, GENERATE_ACTIONS_URL]);
    expect(capture.calls.at(-1)).toEqual({
      url: GENERATE_ACTIONS_URL,
      method: "POST",
      headers: JSON_REQUEST_HEADERS,
      body: JSON.stringify(ACTION_EXPORTS),
    });
  });

  it("refuses the action exports before the wire on a server that generates from YAML files", async () => {
    const { mb, capture } = clientOver([probeResponse(V67_SERVER)], V67_SERVER);

    const error = await thrownBy(() => mb.dataApp.generateActions(ACTION_EXPORTS));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-new",
      detail:
        "This operation is supported up to Metabase v66 (this server is v1.67.0). This server is too new for it.",
      feature: "dataAppSchemaGeneration",
      since: 65,
      tokenFeature: "data-apps",
      serverVersion: "v1.67.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([PROBE_URL]);
  });
});
