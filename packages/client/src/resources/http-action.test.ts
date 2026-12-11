import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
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

const UNLICENSED_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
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

const TEST_URL = "https://mb.example.com/metabase/api/ee/http-action/test";
const GENERATE_URL = "https://mb.example.com/metabase/api/ee/http-action/generate";
const GENERATE_SERVICE_URL = "https://mb.example.com/metabase/api/ee/http-action/generate-service";

const SERVICE_TEXT = `name: CRM
entity_id: cRmSeRvIcE0ExAmPlE0x1
request: { url: "https://crm.example.com/api/v2" }   # the CRM's REST API
`;

const GENERATED_SERVICE = {
  path: "services/crm.yaml",
  contents: `entity_id: cRmSeRvIcE0ExAmPlE0x1
name: CRM
request:
  url: https://crm.example.com/api/v2
serdes/meta:
- model: HttpService
`,
};

const HAND_WRITTEN_FILE = `name: linearProjects
entity_id: IwaI5-PYmhsiVnX69YEH2
type: http_action
http_action:   # a page of projects, from Linear's service
  service: 912P1K0v8o8pu4tx42FtX
  request: { method: POST, body: { type: graphql, query: "query { projects { nodes { id } } }" } }
`;

const GENERATED_FILE = {
  path: "collections/data_actions/linear_projects/linearprojects.yaml",
  contents: `entity_id: IwaI5-PYmhsiVnX69YEH2
http_action:
  request:
    body:
      query: query { projects { nodes { id } } }
      type: graphql
    method: POST
  service: 912P1K0v8o8pu4tx42FtX
name: linearProjects
type: http_action
serdes/meta:
- model: Action
`,
  status: { status: "needs-setup", reasons: ["These secrets aren't set: linear_api_key."] },
};

const DRAFT = {
  type: "http_action",
  http_action: {
    service: "912P1K0v8o8pu4tx42FtX",
    request: {
      method: "POST",
      body: { type: "graphql", query: "query { projects { nodes { id } } }" },
    },
  },
} as const;

// What the endpoint answers for a read the service accepted: the key in `Authorization` is masked,
// and a header the service sent twice is a list.
const ANSWERED_RUN = {
  request: {
    method: "POST",
    url: "https://api.linear.app/graphql",
    headers: { Authorization: "***", "Content-Type": "application/json" },
    body: {
      query: "query Teams($first: Int!) { teams(first: $first) { nodes { id key } } }",
      variables: { first: 2 },
    },
    content_type: "application/json",
  },
  response: {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-complexity": "12",
      "set-cookie": ["a=1", "b=2"],
    },
    body: { data: { teams: { nodes: [{ id: "t1", key: "ENG" }] } } },
    content_type: "application/json",
    truncated: false,
  },
  result: { nodes: [{ id: "t1", key: "ENG" }], has_next_page: false },
};

// A success status that a `failure_when` condition turned into a failure: an error, no result.
const REJECTED_RUN = {
  request: {
    method: "POST",
    url: "https://api.linear.app/graphql",
    headers: { Authorization: "***", "Content-Type": "application/json" },
    body: { query: "query Projects { projects { nodes { id } } }", variables: {} },
    content_type: "application/json",
  },
  response: {
    status: 200,
    headers: { "content-type": "application/json" },
    body: { errors: [{ message: "Query too complex", extensions: { code: "QUERY_TOO_COMPLEX" } }] },
    content_type: "application/json",
    truncated: false,
  },
  error: {
    message: "Query too complex",
    "error-code": "upstream-rejected",
    "failure-condition": { index: 0, path: "errors" },
  },
};

// A request that never reached the service has no response.
const UNSENT_RUN = {
  request: {
    method: "GET",
    url: "http://10.0.0.5/health",
    headers: {},
    body: null,
    content_type: null,
  },
  error: {
    message: "The host 10.0.0.5 is on a network that HTTP requests may not reach.",
    "error-code": "host-not-allowed",
  },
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

describe("HTTP action resource wire requests", () => {
  it("tests a saved action by its id with the parameter values and reads the answered run", async () => {
    const { mb, capture } = clientOver([jsonResponse(ANSWERED_RUN)]);

    const run = await mb.httpAction.test({ action_id: 132, parameters: { first: 2 } });

    expect(run).toEqual(ANSWERED_RUN);
    expect(capture.calls).toEqual([
      {
        url: TEST_URL,
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify({ action_id: 132, parameters: { first: 2 } }),
      },
    ]);
  });

  it("tests a draft and reads a run that failed on a success status", async () => {
    const { mb, capture } = clientOver([jsonResponse(REJECTED_RUN)]);

    const run = await mb.httpAction.test({ action: DRAFT });

    expect(run).toEqual(REJECTED_RUN);
    expect(capture.calls).toEqual([
      {
        url: TEST_URL,
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify({ action: DRAFT }),
      },
    ]);
  });

  it("reads a run whose request never reached the service", async () => {
    const { mb } = clientOver([jsonResponse(UNSENT_RUN)]);

    const run = await mb.httpAction.test({ action_id: 5 });

    expect(run).toEqual(UNSENT_RUN);
  });

  it("passes a non-admin's 403 through, not as a missing feature", async () => {
    const { mb } = clientOver([jsonResponse("You don't have permissions to do that.", 403)]);

    const error = await thrownBy(() => mb.httpAction.test({ action_id: 132 }));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.status).toBe(403);
    expect(error.userMessage).toBe(
      "The request was refused (403): the signed-in user is not allowed to do this.",
    );
  });

  it("passes a refused draft through with the server's field errors", async () => {
    const { mb } = clientOver([
      jsonResponse({ errors: { "http_action.request": "A GET request can't have a body." } }, 400),
    ]);

    const error = await thrownBy(() => mb.httpAction.test({ action: DRAFT }));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.status).toBe(400);
    expect(error.userMessage).toBe("http_action.request: A GET request can't have a body.");
    expect(error.fieldErrors).toEqual({
      "http_action.request": "A GET request can't have a body.",
    });
  });

  it("generates an action file from its text and reads the path and text Metabase writes, and its status", async () => {
    const { mb, capture } = clientOver([jsonResponse(GENERATED_FILE)]);

    const file = await mb.httpAction.generate({ contents: HAND_WRITTEN_FILE });

    expect(file).toEqual(GENERATED_FILE);
    expect(capture.calls).toEqual([
      {
        url: GENERATE_URL,
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify({ contents: HAND_WRITTEN_FILE }),
      },
    ]);
  });

  it.each([
    "collections/data_actions/requestdiscount.yaml",
    "collections/data_actions/discounts/requestdiscount.yaml",
    "collections/data_actions/discounts/2024/requestdiscount.yaml",
  ])("takes a generated file at %s", async (path) => {
    const { mb } = clientOver([jsonResponse({ ...GENERATED_FILE, path })]);

    expect(await mb.httpAction.generate({ contents: HAND_WRITTEN_FILE })).toEqual({
      ...GENERATED_FILE,
      path,
    });
  });

  it.each([
    "http-actions/linearprojects.yaml",
    "collections/main/linearprojects.yaml",
    "collections/data_actions/../../.github/workflows/run.yaml",
    "collections/data_actions/./linearprojects.yaml",
    "collections/data_actions/linear\\linearprojects.yaml",
    "collections/data_actions/linearprojects.yml",
  ])("refuses a generated file at %s, outside the Data actions collections", async (path) => {
    const { mb } = clientOver([jsonResponse({ ...GENERATED_FILE, path })]);

    const error = await thrownBy(() => mb.httpAction.generate({ contents: HAND_WRITTEN_FILE }));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toContain("\n  path: Invalid string: must match pattern");
  });

  it("generates a service file from its text and reads the path and text Metabase writes", async () => {
    const { mb, capture } = clientOver([jsonResponse(GENERATED_SERVICE)]);

    const file = await mb.httpAction.generateService({ contents: SERVICE_TEXT });

    expect(file).toEqual(GENERATED_SERVICE);
    expect(capture.calls).toEqual([
      {
        url: GENERATE_SERVICE_URL,
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify({ contents: SERVICE_TEXT }),
      },
    ]);
  });

  it("passes a service change that would break an action through with the server's message", async () => {
    const message =
      'The HTTP action "updateDeal" would break: http_action.response.cache: A PUT request writes, so it can\'t cache its result.';
    const { mb } = clientOver([jsonResponse({ message }, 400)]);

    const error = await thrownBy(() => mb.httpAction.generateService({ contents: SERVICE_TEXT }));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.status).toBe(400);
    expect(error.userMessage).toBe(message);
  });

  it.each([
    "crm.yaml",
    "services/../crm.yaml",
    "services/crm/crm.yaml",
    "collections/crm.yaml",
    "services/crm.yml",
  ])("refuses a generated service file at %s, outside the services directory", async (path) => {
    const { mb } = clientOver([jsonResponse({ ...GENERATED_SERVICE, path })]);

    const error = await thrownBy(() => mb.httpAction.generateService({ contents: SERVICE_TEXT }));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.userMessage).toContain("\n  path: Invalid string: must match pattern");
  });

  it("explains a missing route on a server older than HTTP actions as the feature it lacks", async () => {
    const { mb, capture } = clientOver(
      [routeMissingResponse(), probeResponse(SERVER_BEFORE_HTTP_ACTIONS)],
      SERVER_BEFORE_HTTP_ACTIONS,
    );

    const error = await thrownBy(() => mb.httpAction.test({ action_id: 132 }));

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
      TEST_URL,
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("explains a premium refusal as the missing data-apps token", async () => {
    const { mb } = clientOver(
      [premiumRefusalResponse("HTTP actions"), probeResponse(UNLICENSED_SERVER)],
      UNLICENSED_SERVER,
    );

    const error = await thrownBy(() => mb.httpAction.test({ action_id: 132 }));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail:
        "This operation requires the 'data-apps' premium feature (not enabled on this server).",
      feature: "dataAppHttpActions",
      since: 67,
      tokenFeature: "data-apps",
      serverVersion: "v1.67.0",
    });
  });
});
