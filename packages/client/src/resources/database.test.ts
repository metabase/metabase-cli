import { assert, describe, expect, it } from "vitest";

import { createClient } from "../client";
import { HttpError } from "../http/errors";
import type { ClientCredentials } from "../http/transport";
import {
  captureFetch,
  jsonResponse,
  probeResponse,
  routeMissingResponse,
  TEST_USER_AGENT,
  thrownBy,
} from "../testing/fetch-capture";
import { CapabilityError } from "../version/capability-error";
import { KNOWN_RANGE } from "../version/known-range";
import { PROBE_PATH } from "../version/probe";
import { createServerProfile } from "../version/profile";

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com/metabase",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const DATABASE = {
  id: 1,
  name: "Warehouse",
  engine: "postgres",
  is_saved_questions: false,
  initial_sync_status: "complete",
};

// What a stub answers: the database without connection details, which the server no longer syncs.
const STUB = { ...DATABASE, is_stub: true, details: {} };

const TABLE = {
  id: 11,
  name: "orders",
  display_name: "Orders",
  description: null,
  db_id: 1,
  schema: "public",
  entity_type: "entity/TransactionTable",
  caveats: null,
  data_layer: null,
  estimated_row_count: null,
  active: true,
};

const JSON_READ_HEADERS = {
  accept: "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const JSON_WRITE_HEADERS = {
  accept: "application/json",
  "content-type": "application/json",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const IMMEDIATE_POLL = { intervalMs: 1, timeoutMs: 1_000 };

const SERVER = createServerProfile({
  edition: "oss",
  version: {
    kind: "release",
    tag: `v0.${KNOWN_RANGE.max}.0`,
    major: KNOWN_RANGE.max,
    patch: 0,
  },
  date: null,
  hash: null,
  tokenFeatures: null,
});

const SERVER_65 = createServerProfile({
  edition: "oss",
  version: { kind: "release", tag: "v0.65.8", major: 65, patch: 8 },
  date: null,
  hash: null,
  tokenFeatures: null,
});

// The newest server without stubbing through the API.
const SERVER_66 = createServerProfile({
  edition: "oss",
  version: { kind: "release", tag: "v0.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: null,
});

function clientOver(responses: Array<Response>) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server: SERVER,
  });
  return { mb, capture };
}

describe("database resource wire requests", () => {
  it("sends the list request with both query parameters to a server a fresh probe finds listing saved questions", async () => {
    const { mb, capture } = clientOver([
      probeResponse(SERVER_65),
      jsonResponse({ data: [DATABASE], total: 1 }),
    ]);

    await mb.database.list({ include: "tables", saved: true });

    expect(capture.calls).toEqual([
      {
        url: `https://mb.example.com/metabase${PROBE_PATH}`,
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
      {
        url: "https://mb.example.com/metabase/api/database?include=tables&saved=true",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("omits unset list parameters from the query string", async () => {
    const { mb, capture } = clientOver([jsonResponse({ data: [DATABASE], total: 1 })]);

    await mb.database.list();

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/database",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("surfaces the server's own count as the list total", async () => {
    const { mb } = clientOver([jsonResponse({ data: [DATABASE], total: 37 })]);

    expect(await mb.database.list()).toEqual({ data: [DATABASE], total: 37 });
  });

  it("sends the get request with the include parameter", async () => {
    const { mb, capture } = clientOver([jsonResponse(DATABASE)]);

    await mb.database.get(1, { include: "tables.fields" });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/database/1?include=tables.fields",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("sends the create request with the connection details", async () => {
    const { mb, capture } = clientOver([
      jsonResponse({ id: 9, name: "Warehouse", engine: "postgres" }),
    ]);
    const body = { name: "Warehouse", engine: "postgres", details: { host: "db", port: 5432 } };

    expect(await mb.database.create(body)).toEqual({
      id: 9,
      name: "Warehouse",
      engine: "postgres",
    });
    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/database",
        method: "POST",
        headers: JSON_WRITE_HEADERS,
        body: JSON.stringify(body),
      },
    ]);
  });

  it("sends the schemas request", async () => {
    const { mb, capture } = clientOver([jsonResponse(["public"])]);

    await mb.database.schemas(1);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/database/1/schemas",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("reports no total for the schemas listing, which the server does not count", async () => {
    const { mb } = clientOver([jsonResponse(["public", "reporting"])]);

    expect(await mb.database.schemas(1)).toEqual({
      data: ["public", "reporting"],
      total: null,
    });
  });

  it("percent-encodes the schema name in the schema-tables path", async () => {
    const { mb, capture } = clientOver([jsonResponse([TABLE])]);

    await mb.database.schemaTables(1, "sales/eu west");

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/database/1/schema/sales%2Feu%20west",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("sends the sync-schema request as a POST without polling when no wait is given", async () => {
    const { mb, capture } = clientOver([jsonResponse({ status: "ok" })]);

    await mb.database.syncSchema(1);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/database/1/sync_schema",
        method: "POST",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("polls the database after the sync-schema POST when a wait schedule is given", async () => {
    const { mb, capture } = clientOver([
      jsonResponse({ status: "ok" }),
      jsonResponse({ ...DATABASE, initial_sync_status: "incomplete" }),
      jsonResponse(DATABASE),
    ]);

    await mb.database.syncSchema(1, { wait: IMMEDIATE_POLL });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/database/1/sync_schema",
        method: "POST",
        headers: JSON_READ_HEADERS,
        body: null,
      },
      {
        url: "https://mb.example.com/metabase/api/database/1",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
      {
        url: "https://mb.example.com/metabase/api/database/1",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("reports the settled sync status once the wait completes", async () => {
    const { mb } = clientOver([jsonResponse({ status: "ok" }), jsonResponse(DATABASE)]);

    expect(await mb.database.syncSchema(1, { wait: IMMEDIATE_POLL })).toEqual({
      id: 1,
      status: "ok",
      initial_sync_status: "complete",
    });
  });

  it("sends the rescan-values request as a POST", async () => {
    const { mb, capture } = clientOver([jsonResponse({ status: "ok" })]);

    await mb.database.rescanValues(1);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/database/1/rescan_values",
        method: "POST",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("answers a rescan-values acknowledgement with the id the caller asked about", async () => {
    const { mb } = clientOver([jsonResponse({ status: "ok" })]);

    expect(await mb.database.rescanValues(9)).toEqual({ id: 9, status: "ok" });
  });

  it("sends the stub request as a bodiless POST", async () => {
    const { mb, capture } = clientOver([jsonResponse(STUB)]);

    await mb.database.stub(1);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/database/1/stub",
        method: "POST",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("answers the database the server made a stub", async () => {
    const { mb } = clientOver([jsonResponse(STUB)]);

    expect(await mb.database.stub(1)).toEqual(STUB);
  });

  it("explains an unrouted stub path on a server older than the route", async () => {
    const { mb, capture } = clientOver([routeMissingResponse(), probeResponse(SERVER_66)]);

    const error = await thrownBy(() => mb.database.stub(1));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v67+ (this server is v0.66.0). Upgrade Metabase to use it.",
      feature: "databaseStubbing",
      since: 67,
      tokenFeature: null,
      serverVersion: "v0.66.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/database/1/stub",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });
});

describe("database.create, connection details the server's error repeats", () => {
  it("masks the passwords the details carry and keeps the host and the database name", async () => {
    const answer = {
      message:
        "Connection to db.example.com/warehouse failed with pg-password through tunnel-password",
      errors: { password: "pg-password was refused" },
    };
    const { mb } = clientOver([jsonResponse(answer, 400)]);

    const error = await thrownBy(() =>
      mb.database.create({
        name: "Warehouse",
        engine: "postgres",
        details: {
          host: "db.example.com",
          port: 5432,
          dbname: "warehouse",
          user: "metabase",
          password: "pg-password",
          "tunnel-enabled": true,
          "tunnel-pass": "tunnel-password",
        },
      }),
    );

    assert(error instanceof HttpError, "expected HttpError");
    expect([error.message, error.fieldErrors, error.developerDetail.body]).toEqual([
      "Connection to db.example.com/warehouse failed with [REDACTED] through [REDACTED]",
      { password: "[REDACTED] was refused" },
      '{"message":"Connection to db.example.com/warehouse failed with [REDACTED] through [REDACTED]","errors":{"password":"[REDACTED] was refused"}}',
    ]);
  });
});
