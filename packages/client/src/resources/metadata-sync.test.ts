import { inspect } from "node:util";

import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
import { ConfigError, NetworkError, ResponseShapeError } from "../errors";
import type { ClientCredentials } from "../http/transport";
import { CapabilityError } from "../version/capability-error";
import { PROBE_PATH } from "../version/probe";
import {
  captureFetch,
  type FetchScript,
  jsonResponse,
  probeResponse,
  TEST_USER_AGENT,
  thrownBy,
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

// Field values past 2^53, which no JavaScript number holds, and a key a newer sender added.
const ANSWER_TEXT =
  '{"format_version":2,"database":"warehouse","engine":"postgres","receiver_database_id":3,"newer_key":1,' +
  '"batches":[{"type":"stats","tables":[{"name":"customers","field_values":[[9007199254740993],[1E400]]}]}],' +
  '"more":false}';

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

function clientOver(script: FetchScript) {
  const capture = captureFetch(script);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
  });
  return { mb, capture };
}

function jsonTextResponse(text: string): Response {
  return new Response(text, { headers: { "content-type": "application/json" } });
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

    const error = await thrownBy(() => mb.metadataSync.request({ database_id: 3 }));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
      feature: "metadataSync",
      since: 67,
      tokenFeature: null,
      serverVersion: "v1.66.0",
    });
    expect(capture.calls).toEqual([PROBE_CALL]);
  });

  it("keeps the keys of the receiver's request that the schema does not name", async () => {
    const built = {
      ...REQUEST,
      receiver_instance_id: "8f0d3c52-5f0e-4f43-9c57-0a5f6a1c2b11",
      schema_filters: { type: "inclusion", patterns: "public" },
    };
    const { mb } = clientOver([probeResponse(SERVER), jsonResponse(built)]);

    expect(await mb.metadataSync.request({ database_id: 3 })).toEqual(built);
  });

  it("sends a request on to changes with the keys a newer receiver added", async () => {
    const { mb, capture } = clientOver([jsonTextResponse(ANSWER_TEXT)]);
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
    expect(answer).toEqual({ text: ANSWER_TEXT });
  });

  it("rejects an answer without more", async () => {
    const answer = {
      format_version: 2,
      database: "warehouse",
      engine: "postgres",
      receiver_database_id: 3,
      batches: [],
    };
    const { mb } = clientOver([jsonResponse(answer)]);

    const error = await thrownBy(() => mb.metadataSync.changes(REQUEST));

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.message).toContain(
      "\n  more: Invalid input: expected boolean, received undefined",
    );
  });

  it("keeps the values of an answer that is not valid JSON out of the error", async () => {
    const text = '{"batches":[["SSN 123-45-6789",oops]]}';
    const { mb } = clientOver([jsonTextResponse(text)]);

    const error = await thrownBy(() => mb.metadataSync.changes(REQUEST));

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      `https://mb.example.com/metabase/api/warehouse/metadata/changes: invalid JSON in a response of ${text.length} characters`,
    );
    expect(inspect(error)).not.toContain("45-6789");
  });

  it("posts the answer to apply as it came and reads whether to ask again", async () => {
    const applied = { more: true, progress: false, counts: COUNTS };
    const { mb, capture } = clientOver([jsonResponse(applied)]);

    const result = await mb.metadataSync.apply({
      database_id: 3,
      response: { text: ANSWER_TEXT },
    });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/warehouse/metadata/apply",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: `{"database_id":3,"response":${ANSWER_TEXT}}`,
      },
    ]);
    expect(result).toEqual(applied);
  });

  it.each([
    {
      name: "adds a second database_id after the answer",
      text: `${ANSWER_TEXT},"database_id":7`,
    },
    { name: "is not JSON", text: '{"batches":[["SSN 123-45-6789",oops]]}' },
    { name: "is JSON but not an answer", text: '{"batches":["SSN 123-45-6789"]}' },
  ])("refuses to apply a text that $name, and quotes none of it", async ({ text }) => {
    const { mb, capture } = clientOver([]);

    const error = await thrownBy(() =>
      mb.metadataSync.apply({ database_id: 3, response: { text } }),
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      "invalid metadata sync answer: the text is not one JSON answer of `changes`",
    );
    expect(inspect(error)).not.toContain("45-6789");
    expect(capture.calls).toEqual([]);
  });

  it("sends an apply once after a network failure, also with idempotent: true", async () => {
    const applied = { more: true, progress: false, counts: COUNTS };
    const { mb, capture } = clientOver([new TypeError("fetch failed"), jsonResponse(applied)]);

    const error = await thrownBy(() =>
      mb.metadataSync.apply(
        { database_id: 3, response: { text: ANSWER_TEXT } },
        { idempotent: true, retries: 2 },
      ),
    );

    expect(error).toBeInstanceOf(NetworkError);
    expect(capture.calls).toHaveLength(1);
  });

  it.each([
    { missing: "more", body: { progress: true, counts: COUNTS } },
    { missing: "progress", body: { more: true, counts: COUNTS } },
  ])("rejects an apply result without $missing", async ({ missing, body }) => {
    const { mb } = clientOver([jsonResponse(body)]);

    const error = await thrownBy(() =>
      mb.metadataSync.apply({ database_id: 3, response: { text: ANSWER_TEXT } }),
    );

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.message).toContain(
      `\n  ${missing}: Invalid input: expected boolean, received undefined`,
    );
  });
});
