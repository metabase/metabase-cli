import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
import { ResponseShapeError } from "../errors";
import type { ClientCredentials } from "../http/transport";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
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

const SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "data-apps": true },
});

const SERVER_BEFORE_HTTP_ACTIONS = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "data-apps": true },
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

const DELETE_HEADERS = {
  accept: "*/*",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const SERVICES_URL = "https://mb.example.com/metabase/api/ee/http-service";

const LINEAR = {
  id: 3,
  entity_id: "912P1K0v8o8pu4tx42FtX",
  name: "Linear",
  description: "Linear's GraphQL API, called with a personal API key",
  builtin: "linear",
  secrets: [
    {
      name: "linear_api_key",
      description: "A personal API key with Read permission",
      allowed_hosts: ["https://api.linear.app"],
    },
  ],
  variables: [
    { name: "linear_api_url", description: "The API root", default: "https://api.linear.app" },
  ],
  request: {
    url: "{{variables.linear_api_url}}/graphql",
    headers: { Authorization: "{{secrets.linear_api_key}}" },
  },
  response: { cache: { ttl_seconds: 300 } },
  creator_id: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  action_count: 2,
  status: "needs-setup",
  status_reasons: ["These secrets aren't set: linear_api_key."],
  can_write: false,
};

const STORED_SECRET = {
  id: 11,
  service_entity_id: "912P1K0v8o8pu4tx42FtX",
  name: "linear_api_key",
  allowed_hosts: [],
  creator_id: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  set: false,
};

const SET_SECRET = {
  ...STORED_SECRET,
  allowed_hosts: ["https://api.linear.app"],
  creator_id: 1,
  set: true,
};

// A name an action uses that differs from a stored secret's only in case: listed, never stored.
const NOT_SET_NAME = { name: "Linear_Api_Key", set: false };

const STORED_VARIABLE = {
  id: 21,
  service_entity_id: "912P1K0v8o8pu4tx42FtX",
  name: "linear_api_url",
  value: null,
  creator_id: null,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
  set: false,
};

const SET_VARIABLE = { ...STORED_VARIABLE, value: "https://linear.example.com", set: true };

function clientOver(responses: FetchScript, server: ServerProfile = SERVER) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server,
  });
  return { mb, capture };
}

describe("HTTP service resource wire requests", () => {
  it("lists the services", async () => {
    const { mb, capture } = clientOver([jsonResponse([LINEAR])]);

    const services = await mb.httpService.list();

    expect(services).toEqual({ data: [LINEAR], total: null });
    expect(capture.calls).toEqual([
      { url: SERVICES_URL, method: "GET", headers: JSON_READ_HEADERS, body: null },
    ]);
  });

  it("lists a service's secrets, stored rows first, then the names no stored row has", async () => {
    const { mb, capture } = clientOver([jsonResponse([STORED_SECRET, NOT_SET_NAME])]);

    const secrets = await mb.httpService.listSecrets(3);

    expect(secrets).toEqual({ data: [STORED_SECRET, NOT_SET_NAME], total: null });
    expect(capture.calls).toEqual([
      { url: `${SERVICES_URL}/3/secret`, method: "GET", headers: JSON_READ_HEADERS, body: null },
    ]);
  });

  it("refuses a listed secret that is neither a stored row nor a name that isn't set", async () => {
    const { mb } = clientOver([jsonResponse([{ name: "linear_api_key", set: true }])]);

    const error = await thrownBy(() => mb.httpService.listSecrets(3));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toContain("the response shape was unexpected:\n  [0]: Invalid input");
  });

  it("gets a secret of a service by its id", async () => {
    const { mb, capture } = clientOver([jsonResponse(SET_SECRET)]);

    const secret = await mb.httpService.getSecret(3, 11);

    expect(secret).toEqual(SET_SECRET);
    expect(capture.calls).toEqual([
      { url: `${SERVICES_URL}/3/secret/11`, method: "GET", headers: JSON_READ_HEADERS, body: null },
    ]);
  });

  it("creates a secret of a service with its value and allowed origins", async () => {
    const { mb, capture } = clientOver([jsonResponse(SET_SECRET)]);
    const body = {
      name: "linear_api_key",
      value: "lin_api_x",
      allowed_hosts: ["https://api.linear.app"],
    };

    const secret = await mb.httpService.createSecret(3, body);

    expect(secret).toEqual(SET_SECRET);
    expect(capture.calls).toEqual([
      {
        url: `${SERVICES_URL}/3/secret`,
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify(body),
      },
    ]);
  });

  it("updates a secret of a service by its id", async () => {
    const { mb, capture } = clientOver([jsonResponse(SET_SECRET)]);
    const body = { value: "lin_api_x", allowed_hosts: ["https://api.linear.app"] };

    const secret = await mb.httpService.updateSecret(3, 11, body);

    expect(secret).toEqual(SET_SECRET);
    expect(capture.calls).toEqual([
      {
        url: `${SERVICES_URL}/3/secret/11`,
        method: "PUT",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify(body),
      },
    ]);
  });

  it("deletes a secret of a service by its id", async () => {
    const { mb, capture } = clientOver([new Response(null, { status: 204 })]);

    await mb.httpService.deleteSecret(3, 11);

    expect(capture.calls).toEqual([
      { url: `${SERVICES_URL}/3/secret/11`, method: "DELETE", headers: DELETE_HEADERS, body: null },
    ]);
  });

  it("lists a service's variables, with the names no stored row has", async () => {
    const { mb, capture } = clientOver([jsonResponse([STORED_VARIABLE, NOT_SET_NAME])]);

    const variables = await mb.httpService.listVariables(3);

    expect(variables).toEqual({ data: [STORED_VARIABLE, NOT_SET_NAME], total: null });
    expect(capture.calls).toEqual([
      { url: `${SERVICES_URL}/3/variable`, method: "GET", headers: JSON_READ_HEADERS, body: null },
    ]);
  });

  it("gets a variable of a service by its id", async () => {
    const { mb, capture } = clientOver([jsonResponse(SET_VARIABLE)]);

    const variable = await mb.httpService.getVariable(3, 21);

    expect(variable).toEqual(SET_VARIABLE);
    expect(capture.calls).toEqual([
      {
        url: `${SERVICES_URL}/3/variable/21`,
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("creates a variable of a service with its value", async () => {
    const { mb, capture } = clientOver([jsonResponse(SET_VARIABLE)]);
    const body = { name: "linear_api_url", value: "https://linear.example.com" };

    const variable = await mb.httpService.createVariable(3, body);

    expect(variable).toEqual(SET_VARIABLE);
    expect(capture.calls).toEqual([
      {
        url: `${SERVICES_URL}/3/variable`,
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify(body),
      },
    ]);
  });

  it("unsets a variable of a service with a null value", async () => {
    const { mb, capture } = clientOver([jsonResponse(STORED_VARIABLE)]);

    const variable = await mb.httpService.updateVariable(3, 21, { value: null });

    expect(variable).toEqual(STORED_VARIABLE);
    expect(capture.calls).toEqual([
      {
        url: `${SERVICES_URL}/3/variable/21`,
        method: "PUT",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify({ value: null }),
      },
    ]);
  });

  it("deletes a variable of a service by its id", async () => {
    const { mb, capture } = clientOver([new Response(null, { status: 204 })]);

    await mb.httpService.deleteVariable(3, 21);

    expect(capture.calls).toEqual([
      {
        url: `${SERVICES_URL}/3/variable/21`,
        method: "DELETE",
        headers: DELETE_HEADERS,
        body: null,
      },
    ]);
  });

  it("reads the services file Metabase generates", async () => {
    const files = [
      {
        path: "metabase.services.ts",
        contents: 'export const linear = { entityId: "912P1K0v8o8pu4tx42FtX" } as const;\n',
      },
    ];
    const { mb, capture } = clientOver([jsonResponse(files)]);

    const result = await mb.httpService.generateSchema();

    expect(result).toEqual(files);
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/apps/generate/services",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("explains a missing route on a server older than HTTP actions as the feature it lacks", async () => {
    const { mb, capture } = clientOver(
      [routeMissingResponse(), probeResponse(SERVER_BEFORE_HTTP_ACTIONS)],
      SERVER_BEFORE_HTTP_ACTIONS,
    );

    const error = await thrownBy(() => mb.httpService.list());

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
      feature: "dataAppHttpActions",
      since: 67,
      tokenFeature: "data-apps",
      serverVersion: "v1.66.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      SERVICES_URL,
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });
});
