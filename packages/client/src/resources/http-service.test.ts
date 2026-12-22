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

function serverAt(major: number): ServerProfile {
  return createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: `v1.${major}.0`, major, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures: { "data-apps": true },
  });
}

const BASE_HEADERS = { "user-agent": TEST_USER_AGENT, "x-api-key": "mb_wire_test_key" };
const READ_HEADERS = { accept: "application/json", ...BASE_HEADERS };
const WRITE_HEADERS = { ...READ_HEADERS, "content-type": "application/json" };
const DELETE_HEADERS = { accept: "*/*", ...BASE_HEADERS };

const SERVICES_URL = "https://mb.example.com/metabase/api/ee/http-service";

const LINEAR = {
  id: 3,
  entity_id: "912P1K0v8o8pu4tx42FtX",
  name: "Linear",
  description: "Linear's GraphQL API, called with a personal API key",
  builtin: "linear",
  secrets: [{ name: "linear_api_key", allowed_hosts: ["https://api.linear.app"] }],
  variables: [{ name: "linear_api_url", default: "https://api.linear.app" }],
  request: { url: "{{variables.linear_api_url}}/graphql" },
  action_count: 2,
  status: "needs-setup",
  status_reasons: ["These secrets aren't set: linear_api_key."],
  can_write: false,
};

const STORED = {
  service_entity_id: "912P1K0v8o8pu4tx42FtX",
  creator_id: 1,
  created_at: "2026-12-01T10:00:00Z",
  updated_at: "2026-12-01T10:00:00Z",
};

const SECRET = {
  ...STORED,
  id: 11,
  name: "linear_api_key",
  allowed_hosts: ["https://api.linear.app"],
  set: true,
};

const VARIABLE = {
  ...STORED,
  id: 21,
  name: "linear_api_url",
  value: "https://linear.example.com",
  set: true,
};

// A name an action uses that differs from a stored one's only in case: listed, never stored.
const NOT_SET_NAME = { name: "Linear_Api_Key", set: false };

const CREATE_SECRET = {
  name: "linear_api_key",
  value: "lin_api_x",
  allowed_hosts: ["https://api.linear.app"],
};

function clientOver(responses: FetchScript, server: ServerProfile = serverAt(67)) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server,
  });
  return { mb, capture };
}

type Client = ReturnType<typeof clientOver>["mb"];

interface WireCase {
  call: (mb: Client) => Promise<unknown>;
  answer: () => Response;
  answered: unknown;
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  body: unknown;
}

const HEADERS_BY_METHOD = {
  GET: READ_HEADERS,
  POST: WRITE_HEADERS,
  PUT: WRITE_HEADERS,
  DELETE: DELETE_HEADERS,
};

function noContent(): Response {
  return new Response(null, { status: 204 });
}

const WIRE_CASES: Record<string, WireCase> = {
  "lists the services": {
    call: (mb) => mb.httpService.list(),
    answer: () => jsonResponse([LINEAR]),
    answered: { data: [LINEAR], total: null },
    method: "GET",
    path: "",
    body: null,
  },
  "lists a service's secrets, then the names no stored one has": {
    call: (mb) => mb.httpService.listSecrets(3),
    answer: () => jsonResponse([SECRET, NOT_SET_NAME]),
    answered: { data: [SECRET, NOT_SET_NAME], total: null },
    method: "GET",
    path: "/3/secret",
    body: null,
  },
  "creates a secret with its value and allowed origins": {
    call: (mb) => mb.httpService.createSecret(3, CREATE_SECRET),
    answer: () => jsonResponse(SECRET),
    answered: SECRET,
    method: "POST",
    path: "/3/secret",
    body: CREATE_SECRET,
  },
  "renames a secret by its id": {
    call: (mb) => mb.httpService.updateSecret(3, 11, { name: "linear_key" }),
    answer: () => jsonResponse(SECRET),
    answered: SECRET,
    method: "PUT",
    path: "/3/secret/11",
    body: { name: "linear_key" },
  },
  "deletes a secret by its id": {
    call: (mb) => mb.httpService.deleteSecret(3, 11),
    answer: noContent,
    answered: undefined,
    method: "DELETE",
    path: "/3/secret/11",
    body: null,
  },
  "lists a service's variables, then the names no stored one has": {
    call: (mb) => mb.httpService.listVariables(3),
    answer: () => jsonResponse([VARIABLE, NOT_SET_NAME]),
    answered: { data: [VARIABLE, NOT_SET_NAME], total: null },
    method: "GET",
    path: "/3/variable",
    body: null,
  },
  "creates a variable with its value": {
    call: (mb) => mb.httpService.createVariable(3, { name: "linear_api_url", value: "x" }),
    answer: () => jsonResponse(VARIABLE),
    answered: VARIABLE,
    method: "POST",
    path: "/3/variable",
    body: { name: "linear_api_url", value: "x" },
  },
  "sets a variable's value by its id": {
    call: (mb) => mb.httpService.updateVariable(3, 21, { value: "https://linear.example.com" }),
    answer: () => jsonResponse(VARIABLE),
    answered: VARIABLE,
    method: "PUT",
    path: "/3/variable/21",
    body: { value: "https://linear.example.com" },
  },
  "deletes a variable by its id": {
    call: (mb) => mb.httpService.deleteVariable(3, 21),
    answer: noContent,
    answered: undefined,
    method: "DELETE",
    path: "/3/variable/21",
    body: null,
  },
};

describe("HTTP service resource wire requests", () => {
  it.each(Object.entries(WIRE_CASES))("%s", async (_title, wire) => {
    const { mb, capture } = clientOver([wire.answer()]);

    const answered = await wire.call(mb);

    expect(answered).toEqual(wire.answered);
    expect(capture.calls).toEqual([
      {
        url: `${SERVICES_URL}${wire.path}`,
        method: wire.method,
        headers: HEADERS_BY_METHOD[wire.method],
        body: wire.body === null ? null : JSON.stringify(wire.body),
      },
    ]);
  });

  it("refuses a listed secret that is neither a stored one nor a name that isn't set", async () => {
    const { mb } = clientOver([jsonResponse([{ name: "linear_api_key", set: true }])]);

    const error = await thrownBy(() => mb.httpService.listSecrets(3));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toContain("the response shape was unexpected:\n  [0]: Invalid input");
  });

  it("explains a missing route on a server older than HTTP actions as the feature it lacks", async () => {
    const older = serverAt(66);
    const { mb, capture } = clientOver([routeMissingResponse(), probeResponse(older)], older);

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
