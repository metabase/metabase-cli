import { describe, expect, it } from "vitest";

import { createClient } from "../client";
import type { ClientCredentials } from "../http/transport";
import { PROBE_PATH } from "../version/probe";
import {
  captureFetch,
  jsonResponse,
  probeResponse,
  TEST_USER_AGENT,
} from "../testing/fetch-capture";
import { createServerProfile } from "../version/profile";

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com/metabase",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const JSON_REQUEST_HEADERS = {
  accept: "application/json",
  "content-type": "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const PROBE_CALL = {
  url: `https://mb.example.com/metabase${PROBE_PATH}`,
  method: "GET",
  headers: {
    accept: "application/json",
    "user-agent": TEST_USER_AGENT,
    "x-api-key": "mb_wire_test_key",
  },
  body: null,
};

const SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: null,
});

// It serves the same routes in another format, and answers `request` with a 200.
const CURSOR_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: null,
});

const BLOCK = { start: ["public", "orders"], hash: "a".repeat(64) };

const REQUEST = {
  database: "warehouse",
  engine: "postgres",
  receiver_database_id: 3,
  format_versions: [2],
  known: { tables: [BLOCK], newer_kind: [BLOCK], database: "b".repeat(64) },
};

const ANSWER = {
  format_version: 2,
  database: "warehouse",
  engine: "postgres",
  receiver_database_id: 3,
  batches: [
    {
      type: "tables",
      covers: [{ from: null, to: ["public", "people"] }],
      tables: [{ name: "orders", hash: "c".repeat(64), newer_key: { a: 1 } }],
    },
  ],
  more: true,
};

const COUNTS = {
  values_dropped: 0,
  tables_skipped: 0,
  left_out: 0,
  database_updated: 0,
  tables_inserted: 1,
  tables_updated: 2,
  tables_unchanged: 3,
  tables_retired: 4,
  fields_inserted: 5,
  fields_updated: 6,
  fields_retired: 7,
  link_tables_updated: 0,
  link_tables_cleared: 0,
  fks_changed: 0,
  stats_tables_updated: 0,
  stats_tables_cleared: 0,
  field_values_inserted: 0,
  field_values_updated: 0,
};

function clientOver(responses: Array<Response>) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
  });
  return { mb, capture };
}

describe("metadata-sync resource wire requests", () => {
  it("posts the receiver's database id to request and keeps what the receiver has", async () => {
    const { mb, capture } = clientOver([probeResponse(SERVER), jsonResponse(REQUEST)]);

    const request = await mb.metadataSync.request({ database_id: 3 });

    expect(capture.calls).toEqual([
      PROBE_CALL,
      {
        url: "https://mb.example.com/metabase/api/warehouse/metadata/request",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: '{"database_id":3}',
      },
    ]);
    expect(request).toEqual(REQUEST);
  });

  it("refuses request before the wire on a server that copies in cursor pages", async () => {
    const { mb, capture } = clientOver([probeResponse(CURSOR_SERVER)]);

    await expect(mb.metadataSync.request({ database_id: 3 })).rejects.toMatchObject({
      name: "CapabilityError",
      developerDetail: {
        reason: "version-too-old",
        detail:
          "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
        feature: "metadataSync",
        since: 67,
        tokenFeature: null,
        serverVersion: "v1.66.0",
      },
    });
    expect(capture.calls).toEqual([PROBE_CALL]);
  });

  it("sends a request on to changes with the keys a newer receiver added", async () => {
    const { mb, capture } = clientOver([jsonResponse(ANSWER)]);
    const request = { ...REQUEST, schema_filters: { type: "inclusion", patterns: "public" } };

    const answer = await mb.metadataSync.changes(request);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/warehouse/metadata/changes",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify(request),
      },
    ]);
    expect(answer).toEqual(ANSWER);
  });

  it("posts the answer to apply as it came and reads whether to ask again", async () => {
    const applied = { more: true, progress: false, counts: COUNTS };
    const { mb, capture } = clientOver([jsonResponse(applied)]);

    const result = await mb.metadataSync.apply({ database_id: 3, response: ANSWER });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/warehouse/metadata/apply",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify({ database_id: 3, response: ANSWER }),
      },
    ]);
    expect(result).toEqual(applied);
  });
});
