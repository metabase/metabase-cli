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

const REQUEST = {
  id: 3,
  transform_id: 7,
  index_name: "orders_created_at_idx",
  structured: {
    kind: "btree",
    name: "orders_created_at_idx",
    columns: [{ name: "created_at", direction: "desc" }],
  },
  status: "create-pending",
  error_message: null,
  created_by: 1,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  last_executed_at: null,
};

const MANAGED_INDEX = {
  metabase_managed: true,
  present_in_warehouse: false,
  name: "orders_created_at_idx",
  kind: "btree",
  key_columns: ["created_at"],
  include_columns: [],
  is_unique: false,
  is_primary: false,
  is_valid: true,
  partial_predicate: null,
  access_method: null,
  request: REQUEST,
};

const JSON_READ_HEADERS = {
  accept: "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const SERVER_64 = createServerProfile({
  edition: "oss",
  version: { kind: "release", tag: "v0.64.0", major: 64, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: {},
});

const SERVER_63 = createServerProfile({
  edition: "oss",
  version: { kind: "release", tag: "v0.63.0", major: 63, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: {},
});

function clientOver(responses: FetchScript, server: ServerProfile = SERVER_64) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server,
  });
  return { mb, capture };
}

describe("transform-index resource wire requests", () => {
  it("sends the list request for one transform", async () => {
    const { mb, capture } = clientOver([jsonResponse({ data: [MANAGED_INDEX] })]);

    await mb.transformIndex.list({ "transform-id": 7 });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/index?transform-id=7",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("answers a listing whose warehouse was read with no warehouse error", async () => {
    const { mb } = clientOver([jsonResponse({ data: [MANAGED_INDEX] })]);

    expect(await mb.transformIndex.list({ "transform-id": 7 })).toEqual({
      data: [MANAGED_INDEX],
      total: null,
      warehouse_error: null,
    });
  });

  it("keeps the reason the warehouse could not be read beside the managed requests", async () => {
    const { mb } = clientOver([
      jsonResponse({ data: [MANAGED_INDEX], warehouse_error: "relation does not exist" }),
    ]);

    expect(await mb.transformIndex.list({ "transform-id": 7 })).toEqual({
      data: [MANAGED_INDEX],
      total: null,
      warehouse_error: "relation does not exist",
    });
  });

  it("explains an unrouted call on a server older than the route", async () => {
    const { mb, capture } = clientOver(
      [routeMissingResponse(), probeResponse(SERVER_63)],
      SERVER_63,
    );

    const error = await thrownBy(() => mb.transformIndex.list({ "transform-id": 7 }));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v64+ (this server is v0.63.0). Upgrade Metabase to use it.",
      feature: "transformIndexes",
      since: 64,
      tokenFeature: null,
      serverVersion: "v0.63.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/index?transform-id=7",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });
});
