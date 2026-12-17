import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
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

const JSON_REQUEST_HEADERS = {
  accept: "application/json",
  "content-type": "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const TEST_URL = "https://mb.example.com/metabase/api/ee/http-action/test";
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

function clientOver(responses: FetchScript, server: ServerProfile = serverAt(67)) {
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

  it("explains a missing route on a server older than HTTP actions as the feature it lacks", async () => {
    const older = serverAt(66);
    const { mb, capture } = clientOver([routeMissingResponse(), probeResponse(older)], older);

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
});
