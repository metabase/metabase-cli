import { assert, describe, expect, it } from "vitest";
import { z } from "zod";

import { createClient, type MetabaseClient } from "../client";
import {
  DATA_TEST_TYPES,
  type DataTestDefinition,
  type DataTestType,
  isDataTestCode,
} from "../domain/data-test";
import { ConfigError, ResponseShapeError } from "../errors";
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

const DEFINITION: DataTestDefinition = {
  name: "orders keep every row",
  description: null,
  inputs: [
    {
      table: { schema: "public", name: "orders" },
      format: "rows",
      columns: [{ name: "id", cast_type: "INTEGER" }],
      rows: [{ id: 1 }],
    },
  ],
  expectations: [{ type: "empty", name: "no nulls", sql: "SELECT * FROM out WHERE id IS NULL" }],
};

const TEST = {
  id: 12,
  entity_id: "abcdefghijklmnopqrstu",
  transform_id: 7,
  creator_id: 1,
  name: "orders keep every row",
  description: null,
  inputs: DEFINITION.inputs,
  expectations: DEFINITION.expectations,
  created_at: "2026-09-01T00:00:00Z",
  updated_at: "2026-09-01T00:00:00Z",
};

const RUN_RESULT = {
  status: "passed",
  expectations: [{ name: "no nulls", type: "empty", status: "passed" }],
  tables: { mb_test_1a2b: "public.orders" },
};

const REFUSAL = {
  message: "The h2 database of this transform does not support transform testing.",
  "error-code": "transform-test.unsupported-driver",
  "transform-id": 7,
};

const MALLI_ENVELOPE = {
  errors: { name: "value must be a non-blank string." },
  "specific-errors": { name: ["should be at least 1 character"] },
};

const FIXTURE_INPUT = {
  table: { schema: "public", name: "orders" },
  format: "fixture",
  fixture_id: "Xk3bJ0p9aLrTex8Gq1V2n",
} as const;

// What a server without fixtures answers an input that names one: its input dispatch knows no such
// format.
const UNKNOWN_FORMAT_ENVELOPE = {
  errors: { inputs: "Invalid dispatch value" },
  "specific-errors": { inputs: ["Invalid dispatch value"] },
};

const UNPROCESSABLE_STATUS = 422;
const BAD_REQUEST_STATUS = 400;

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

const BINARY_READ_HEADERS = {
  accept: "*/*",
  "user-agent": TEST_USER_AGENT,
  "x-api-key": "mb_wire_test_key",
};

const SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.65.0", major: 65, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "transforms-testing": true },
});

const UNLICENSED_SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.65.0", major: 65, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "transforms-testing": false },
});

const LICENSED_64 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.64.0", major: 64, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "transforms-testing": true },
});

const LICENSED_66 = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.0", major: 66, patch: 0 },
  date: null,
  hash: null,
  tokenFeatures: { "transforms-testing": true },
});

const NOW = "2026-10-13T00:00:00Z";

function clientOver(responses: FetchScript, server: ServerProfile = SERVER) {
  const capture = captureFetch(responses);
  const mb = createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server,
  });
  return { mb, capture };
}

describe("data-test resource wire requests for a transform test", () => {
  it("reports no total for the listing, which the server does not count", async () => {
    const { mb } = clientOver([jsonResponse([TEST])]);

    expect(await mb.dataTest.list("transform")).toEqual({
      data: [{ ...TEST, now: null }],
      total: null,
    });
  });

  it("reads a test as on the real clock from a server that fixes none", async () => {
    const { mb } = clientOver([jsonResponse(TEST)]);

    expect(await mb.dataTest.get("transform", 12)).toEqual({ ...TEST, now: null });
  });

  it("sends the fixed clock a definition carries", async () => {
    const definition = { ...DEFINITION, now: NOW };
    const { mb, capture } = clientOver(
      [probeResponse(LICENSED_66), jsonResponse({ ...TEST, now: NOW })],
      LICENSED_66,
    );

    await mb.dataTest.create("transform", 7, definition);

    expect(capture.calls.map(({ url, body }) => ({ url, body }))).toEqual([
      { url: `https://mb.example.com/metabase${PROBE_PATH}`, body: null },
      {
        url: "https://mb.example.com/metabase/api/ee/transform-test",
        body: JSON.stringify({ ...definition, transform_id: 7 }),
      },
    ]);
  });

  it.each([
    ["an update", (mb: MetabaseClient) => mb.dataTest.update("transform", 12, { now: NOW })],
    [
      "a create",
      (mb: MetabaseClient) => mb.dataTest.create("transform", 7, { ...DEFINITION, now: NOW }),
    ],
  ] as const)(
    "refuses `now` on %s before sending to a server that fixes no clock, which would drop it",
    async (_, write) => {
      const { mb, capture } = clientOver([probeResponse(SERVER)]);

      const error = await thrownBy(() => write(mb));

      assert(error instanceof CapabilityError, "expected CapabilityError");
      expect(error.developerDetail).toEqual({
        reason: "version-too-old",
        detail:
          "This operation requires Metabase v66+ (this server is v1.65.0). Upgrade Metabase to use it.",
        feature: "dataTestFixedClock",
        since: 66,
        tokenFeature: "transforms-testing",
        serverVersion: "v1.65.0",
      });
      expect(capture.calls.map((call) => call.url)).toEqual([
        `https://mb.example.com/metabase${PROBE_PATH}`,
      ]);
    },
  );

  it("sends a null `now` to a server that fixes no clock, where the test is on the real clock already", async () => {
    const { mb, capture } = clientOver([jsonResponse(TEST)]);

    await mb.dataTest.update("transform", 12, { now: null });

    expect(capture.calls.map((call) => call.body)).toEqual(['{"now":null}']);
  });

  it("sends the get request", async () => {
    const { mb, capture } = clientOver([jsonResponse(TEST)]);

    await mb.dataTest.get("transform", 12);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/transform-test/12",
        method: "GET",
        headers: JSON_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("sends the update request as a PUT carrying only the fields given", async () => {
    const { mb, capture } = clientOver([jsonResponse({ ...TEST, name: "renamed" })]);

    await mb.dataTest.update("transform", 12, { name: "renamed" });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/transform-test/12",
        method: "PUT",
        headers: JSON_REQUEST_HEADERS,
        body: '{"name":"renamed"}',
      },
    ]);
  });

  it("sends the delete request as a bodiless DELETE accepting any content type", async () => {
    const { mb, capture } = clientOver([new Response(null, { status: 204 })]);

    await mb.dataTest.delete("transform", 12);

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/ee/transform-test/12",
        method: "DELETE",
        headers: BINARY_READ_HEADERS,
        body: null,
      },
    ]);
  });

  it("surfaces a run refusal as an HttpError carrying a data test code", async () => {
    const { mb } = clientOver([jsonResponse(REFUSAL, UNPROCESSABLE_STATUS)]);

    const error = await thrownBy(() => mb.dataTest.run("transform", 12));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.status).toBe(UNPROCESSABLE_STATUS);
    expect(error.errorCode).toBe("transform-test.unsupported-driver");
    assert(error.errorCode !== null, "expected an error code");
    expect(isDataTestCode(error.errorCode)).toBe(true);
    expect(error.userMessage).toBe(
      "The h2 database of this transform does not support transform testing.",
    );
  });

  it("keeps the tables a refusal names", async () => {
    const { mb } = clientOver([
      jsonResponse(
        {
          message: "The transform reads PUBLIC.PEOPLE, which has no test input.",
          "error-code": "transform-test.missing-inputs",
          tables: ["PUBLIC.PEOPLE"],
        },
        BAD_REQUEST_STATUS,
      ),
    ]);

    const error = await thrownBy(() => mb.dataTest.run("transform", 12));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.tables).toEqual(["PUBLIC.PEOPLE"]);
  });

  it("recognises a data test code by its type's prefix, including one newer than this client", () => {
    expect(
      [
        "transform-test.some-new-refusal",
        "card-test.unused-inputs",
        "dashboard-test.missing-inputs",
        "some-other.code",
      ].map(isDataTestCode),
    ).toEqual([true, true, false, false]);
  });

  it("surfaces a create rejection without a code as the field errors it carries", async () => {
    const { mb } = clientOver([jsonResponse(MALLI_ENVELOPE, BAD_REQUEST_STATUS)]);

    const error = await thrownBy(() => mb.dataTest.create("transform", 7, DEFINITION));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.status).toBe(BAD_REQUEST_STATUS);
    expect(error.errorCode).toBeNull();
    expect(error.fieldErrors).toEqual({ name: "value must be a non-blank string." });
    expect(error.specificFieldErrors).toEqual({ name: "should be at least 1 character" });
  });

  it.each([
    [
      "a create",
      (mb: MetabaseClient) =>
        mb.dataTest.create("transform", 7, { ...DEFINITION, inputs: [FIXTURE_INPUT] }),
    ],
    [
      "an update",
      (mb: MetabaseClient) => mb.dataTest.update("transform", 12, { inputs: [FIXTURE_INPUT] }),
    ],
  ] as const)(
    "explains the rejection of %s with a fixture input by a server without fixtures",
    async (_, write) => {
      const { mb } = clientOver([
        jsonResponse(UNKNOWN_FORMAT_ENVELOPE, BAD_REQUEST_STATUS),
        probeResponse(SERVER),
      ]);

      const error = await thrownBy(() => write(mb));

      assert(error instanceof CapabilityError, "expected CapabilityError");
      expect(error.developerDetail).toEqual({
        reason: "version-too-old",
        detail:
          "This operation requires Metabase v66+ (this server is v1.65.0). Upgrade Metabase to use it.",
        feature: "dataTestFixtures",
        since: 66,
        tokenFeature: "transforms-testing",
        serverVersion: "v1.65.0",
      });
    },
  );

  it("explains an unrouted call on a server older than the route, whatever its token grants", async () => {
    const { mb, capture } = clientOver(
      [routeMissingResponse(), probeResponse(LICENSED_64)],
      LICENSED_64,
    );

    const error = await thrownBy(() => mb.dataTest.list("transform"));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v65+ (this server is v1.64.0). Upgrade Metabase to use it.",
      feature: "transformTests",
      since: 65,
      tokenFeature: "transforms-testing",
      serverVersion: "v1.64.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/transform-test",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("explains a premium refusal as the missing transforms-testing token", async () => {
    const { mb, capture } = clientOver(
      [premiumRefusalResponse("Transforms testing"), probeResponse(UNLICENSED_SERVER)],
      UNLICENSED_SERVER,
    );

    const error = await thrownBy(() => mb.dataTest.list("transform"));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.userMessage).toBe(
      "This operation requires the 'transforms-testing' premium feature (not enabled on this server).",
    );
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail:
        "This operation requires the 'transforms-testing' premium feature (not enabled on this server).",
      feature: "transformTests",
      since: 65,
      tokenFeature: "transforms-testing",
      serverVersion: "v1.65.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/transform-test",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });
});

describe.each(DATA_TEST_TYPES)("data-test resource wire requests for a %s test", (type) => {
  const { transform_id: _transformId, ...shared } = TEST;
  const stored = { ...shared, [`${type}_id`]: 7, parameters: {}, now: null };
  const base = `https://mb.example.com/metabase/api/ee/${type}-test`;

  it("lists the tests of one entity under the type's own filter", async () => {
    const { mb, capture } = clientOver([jsonResponse([stored])]);

    await mb.dataTest.list(type, 7);

    expect(capture.calls.map((call) => call.url)).toEqual([`${base}?${type}-id=7`]);
  });

  it("asks for the tests of archived entities only when told to", async () => {
    const { mb, capture } = clientOver([jsonResponse([stored]), jsonResponse([stored])]);

    await mb.dataTest.list(type, null, { "include-archived": true });
    await mb.dataTest.list(type, null);

    expect(capture.calls.map((call) => call.url)).toEqual([`${base}?include-archived=true`, base]);
  });

  it("creates a test with the entity's id under the type's own key", async () => {
    const { mb, capture } = clientOver([jsonResponse(stored)]);
    const definition = type === "action" ? { ...DEFINITION, parameters: {} } : DEFINITION;

    await mb.dataTest.create(type, 7, definition);

    expect(capture.calls.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
      { method: "POST", url: base, body: JSON.stringify({ ...definition, [`${type}_id`]: 7 }) },
    ]);
  });

  it("runs a test in one bodiless POST", async () => {
    const { mb, capture } = clientOver([jsonResponse(RUN_RESULT)]);

    expect(await mb.dataTest.run(type, 12)).toEqual(RUN_RESULT);
    expect(capture.calls.map(({ method, url, body }) => ({ method, url, body }))).toEqual([
      { method: "POST", url: `${base}/12/run`, body: null },
    ]);
  });
});

describe("data-test resource list with each test's newest run", () => {
  const RUN = {
    id: 40,
    test_type: "segment",
    test_id: 12,
    status: "failed",
    initiated_by: 1,
    database_id: 2,
    start_time: "2026-12-01T00:00:00Z",
    end_time: "2026-12-01T00:00:03Z",
    last_heartbeat: "2026-12-01T00:00:03Z",
  };
  const { transform_id: _transformId, ...shared } = TEST;
  const ran = { ...shared, segment_id: 7, now: null, can_run: true, last_run: RUN };
  const neverRan = { ...ran, id: 13, last_run: null };

  it("reads every test of one type with its newest run, or null for a test never run, in one request after the probe", async () => {
    const { mb, capture } = clientOver([probeResponse(LICENSED_66), jsonResponse([ran, neverRan])]);

    expect(
      await mb.dataTest.listWithLastRun("segment", null, { "include-archived": true }),
    ).toEqual({ data: [ran, neverRan], total: null });
    expect(capture.calls.map((call) => call.url)).toEqual([
      `https://mb.example.com/metabase${PROBE_PATH}`,
      "https://mb.example.com/metabase/api/ee/segment-test?include-archived=true",
    ]);
  });

  it("refuses before the list on a server that stores no runs, whose tests carry no newest run", async () => {
    const { mb, capture } = clientOver([probeResponse(SERVER)]);

    const error = await thrownBy(() => mb.dataTest.listWithLastRun("transform"));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v66+ (this server is v1.65.0). Upgrade Metabase to use it.",
      feature: "dataTestRuns",
      since: 66,
      tokenFeature: "transforms-testing",
      serverVersion: "v1.65.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });
});

describe("data-test resource refusals of a card test", () => {
  it("keeps the columns each input lacks, keyed by its table, when a card test is refused for them", async () => {
    const { mb } = clientOver([
      jsonResponse(
        {
          message:
            "Test input(s) lack column(s) that the query under test reads: public.orders: tax_cents. Declare each in the input for its table, spelled as the table spells it.",
          "error-code": "card-test.missing-input-columns",
          tables: ["public.orders"],
          columns: { "public.orders": ["tax_cents"] },
        },
        BAD_REQUEST_STATUS,
      ),
    ]);

    const error = await thrownBy(() => mb.dataTest.create("card", 7, DEFINITION));

    assert(error instanceof HttpError, "expected HttpError");
    expect([error.tables, error.tableColumns, error.columns]).toEqual([
      ["public.orders"],
      { "public.orders": ["tax_cents"] },
      null,
    ]);
  });

  it("keeps the output columns a card test run names when the card answers two of one name", async () => {
    const { mb } = clientOver([
      jsonResponse(
        {
          message:
            "The output of the query under test has more than one column named: total. A run stores the output in a table, which cannot hold two columns of one name.",
          "error-code": "card-test.duplicate-output-columns",
          columns: ["total"],
        },
        UNPROCESSABLE_STATUS,
      ),
    ]);

    const error = await thrownBy(() => mb.dataTest.run("card", 12));

    assert(error instanceof HttpError, "expected HttpError");
    expect([error.columns, error.tableColumns]).toEqual([["total"], null]);
  });

  it("keeps the placeholders a card test is refused for", async () => {
    const { mb } = clientOver([
      jsonResponse(
        {
          message:
            'Expectation "e" uses placeholders a test does not know: {{orders}}. Write {{output}} for the output of the query under test.',
          "error-code": "card-test.unknown-placeholder",
          placeholders: ["{{orders}}"],
        },
        BAD_REQUEST_STATUS,
      ),
    ]);

    const error = await thrownBy(() => mb.dataTest.create("card", 7, DEFINITION));

    assert(error instanceof HttpError, "expected HttpError");
    expect(error.placeholders).toEqual(["{{orders}}"]);
  });

  const DATABASE_REFUSAL = {
    message:
      "Data tests on this database require a read-only default connection, apart from temporary tables. Its login may change public.orders (insert, update, delete).",
    "error-code": "card-test.writable-default-login",
  };

  // A 422 is no feature's refusal, so the client sends no probe to explain it.
  it.each([
    ["create", (mb: MetabaseClient) => mb.dataTest.create("card", 7, DEFINITION)],
    [
      "update",
      (mb: MetabaseClient) =>
        mb.dataTest.update("card", 12, { expectations: DEFINITION.expectations }),
    ],
    ["run", (mb: MetabaseClient) => mb.dataTest.run("card", 12)],
  ])(
    "surfaces a refusal of the card's database on %s as the server's message and code, asking nothing more",
    async (_method, call) => {
      const { mb, capture } = clientOver(
        [jsonResponse(DATABASE_REFUSAL, UNPROCESSABLE_STATUS)],
        LICENSED_66,
      );

      const error = await thrownBy(() => call(mb));

      assert(error instanceof HttpError, "expected HttpError");
      expect([error.status, error.errorCode, error.userMessage]).toEqual([
        UNPROCESSABLE_STATUS,
        "card-test.writable-default-login",
        DATABASE_REFUSAL.message,
      ]);
      expect(capture.calls).toHaveLength(1);
    },
  );
});

describe("data-test resource path", () => {
  it("refuses a type outside the vocabulary before sending, so a caller outside TypeScript cannot reach another path", async () => {
    const { mb, capture } = clientOver([]);
    // Stands for a caller with no type checker, whose type is any string.
    const unchecked = z.custom<DataTestType>(() => true).parse("../../api/card/1#");

    await expect(mb.dataTest.delete(unchecked, 1)).rejects.toThrow(z.ZodError);
    expect(capture.calls).toEqual([]);
  });
});

describe.each(["card", "segment", "measure", "action"] as const)(
  "data-test resource refusals for a %s test",
  (type) => {
    it("explains an unrouted call on a server without the type as the type's own feature", async () => {
      const { mb, capture } = clientOver([routeMissingResponse(), probeResponse(SERVER)], SERVER);

      const error = await thrownBy(() => mb.dataTest.get(type, 12));

      assert(error instanceof CapabilityError, "expected CapabilityError");
      expect(error.developerDetail).toEqual({
        reason: "version-too-old",
        detail:
          "This operation requires Metabase v66+ (this server is v1.65.0). Upgrade Metabase to use it.",
        feature: `${type}Tests`,
        since: 66,
        tokenFeature: "transforms-testing",
        serverVersion: "v1.65.0",
      });
      expect(capture.calls.map((call) => call.url)).toEqual([
        `https://mb.example.com/metabase/api/ee/${type}-test/12`,
        `https://mb.example.com/metabase${PROBE_PATH}`,
      ]);
    });
  },
);

describe("data-test resource on a build whose version serves a type it has no route for", () => {
  const BETA_66 = createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: "v1.66.0.4-beta", major: 66, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures: { "transforms-testing": true },
  });

  it("names the type's feature as one this build does not serve", async () => {
    const { mb, capture } = clientOver([routeMissingResponse(), probeResponse(BETA_66)], BETA_66);

    const error = await thrownBy(() => mb.dataTest.list("action"));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "route-missing",
      detail:
        "This operation needs 'actionTests', which this server (v1.66.0.4-beta) should serve by its version, but it has no route for the request. A pre-release build can lack what its release serves; if this is one, a later build may serve it.",
      feature: "actionTests",
      since: 66,
      tokenFeature: "transforms-testing",
      serverVersion: "v1.66.0.4-beta",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      "https://mb.example.com/metabase/api/ee/action-test",
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });
});

describe.each(["segment", "measure"] as const)(
  "data-test resource fixed clock of a %s test, which every server with the type fixes",
  (type) => {
    const { transform_id: _transformId, ...shared } = TEST;
    const stored = { ...shared, [`${type}_id`]: 7, now: NOW };

    it("sends `now` with no check beyond the type's own", async () => {
      const { mb, capture } = clientOver([jsonResponse(stored)], LICENSED_66);

      await mb.dataTest.update(type, 12, { now: NOW });

      expect(capture.calls.map(({ url, body }) => ({ url, body }))).toEqual([
        {
          url: `https://mb.example.com/metabase/api/ee/${type}-test/12`,
          body: JSON.stringify({ now: NOW }),
        },
      ]);
    });
  },
);

describe("data-test resource fixed clock of an action test, which no server fixes", () => {
  it.each([
    ["an update", (mb: MetabaseClient) => mb.dataTest.update("action", 12, { now: NOW })],
    [
      "a create",
      (mb: MetabaseClient) => mb.dataTest.create("action", 7, { ...DEFINITION, now: NOW }),
    ],
  ] as const)(
    "refuses `now` on %s before sending, since the server would drop it",
    async (_, write) => {
      const { mb, capture } = clientOver([], LICENSED_66);

      const error = await thrownBy(() => write(mb));

      assert(error instanceof ConfigError, "expected ConfigError");
      expect(error.message).toBe("action tests take no `now`");
      expect(capture.calls).toEqual([]);
    },
  );

  it("sends the null `now` a test read in full carries", async () => {
    const { transform_id: _transformId, ...shared } = TEST;
    const stored = { ...shared, action_id: 7, parameters: null };
    const { mb, capture } = clientOver([jsonResponse(stored)], LICENSED_66);

    await mb.dataTest.update("action", 12, { now: null });

    expect(capture.calls.map((call) => call.body)).toEqual(['{"now":null}']);
  });
});

describe("data-test resource ad hoc run of an archive's tests", () => {
  const LICENSED_67 = createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures: { "transforms-testing": true },
  });
  const HEALTH_67 = createServerProfile({
    edition: "ee",
    version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
    date: null,
    hash: null,
    tokenFeatures: { "transforms-testing": true, "data-test-quality": true },
  });
  // The capture reads a part as text, so the archive is text here; the client sends its bytes as
  // they are.
  const ARCHIVE_TEXT = "archive bytes";
  const ADHOC_URL = "https://mb.example.com/metabase/api/ee/data-test-run/adhoc";
  const ADHOC_RUN = {
    status: "failed",
    results: [
      {
        test_type: "transform",
        entity_id: "Hh0bP0rS6Vm2aKZr3wqmQ",
        name: "no null ids",
        file: "collections/main/transforms/people_summary/no_null_ids.yaml",
        subject: { entity_id: "aB3dE5fG7hI9jK1lM3nO5", from: "archive" },
        status: "passed",
        result: RUN_RESULT,
      },
      {
        test_type: "transform",
        entity_id: "Zz9yX8wV7uT6sR5qP4oN3",
        name: "reads an undeclared table",
        file: "collections/main/transforms/people_summary/reads_an_undeclared_table.yaml",
        subject: { entity_id: "aB3dE5fG7hI9jK1lM3nO5", from: "archive" },
        status: "refused",
        error: {
          error_code: "transform-test.missing-inputs",
          message: "The query under test reads tables with no test input: public.orders",
        },
      },
      {
        test_type: "transform",
        entity_id: "Yy8xW7vU6tS5rQ4pO3nM2",
        name: "of a gone transform",
        file: "collections/main/transforms/gone/of_a_gone_transform.yaml",
        subject: { entity_id: "Gg1hI2jK3lM4nO5pQ6rS7", from: null },
        status: "missing",
        error: { message: "No transform with entity id Gg1hI2jK3lM4nO5pQ6rS7" },
      },
    ],
  };

  it("uploads the archive as multipart form data, as a read, and reads one result per test", async () => {
    const { mb, capture } = clientOver([jsonResponse(ADHOC_RUN)], LICENSED_67);

    const run = await mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT));

    expect(run).toEqual(ADHOC_RUN);
    expect(capture.calls).toEqual([
      {
        url: ADHOC_URL,
        method: "POST",
        headers: JSON_READ_HEADERS,
        body: {
          parts: [
            {
              name: "file",
              value: ARCHIVE_TEXT,
              filename: "archive.tgz",
              contentType: "application/gzip",
            },
          ],
        },
      },
    ]);
  });

  it("sends the picked tests as one part holding a JSON array, and reads results without a file", async () => {
    const picked = {
      status: "failed",
      results: [
        {
          test_type: "card",
          entity_id: "Cc1dD2eE3fF4gG5hH6iI7",
          name: "a card test",
          file: "collections/main/cards/revenue/a_card_test.yaml",
          subject: { entity_id: "Rr1sS2tT3uU4vV5wW6xX7", from: null },
          status: "refused",
          error: {
            error_code: "card-test.unsupported-test-type",
            message: "An ad hoc run runs transform tests only.",
          },
        },
        {
          entity_id: "adhocNoSuchTest000001",
          status: "missing",
          error: { message: "The archive has no test with entity id adhocNoSuchTest000001." },
        },
      ],
    };
    const { mb, capture } = clientOver([jsonResponse(picked)], LICENSED_67);
    const tests = ["Cc1dD2eE3fF4gG5hH6iI7", "adhocNoSuchTest000001"];

    const run = await mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT), { tests });

    expect(run).toEqual(picked);
    expect(capture.calls.map((call) => call.body)).toEqual([
      {
        parts: [
          {
            name: "file",
            value: ARCHIVE_TEXT,
            filename: "archive.tgz",
            contentType: "application/gzip",
          },
          {
            name: "tests",
            value: JSON.stringify(tests),
            filename: null,
            contentType: null,
          },
        ],
      },
    ]);
  });

  it("refuses health before the upload on a server without the data-test-quality token", async () => {
    const { mb, capture } = clientOver([probeResponse(LICENSED_67)], LICENSED_67);

    const error = await thrownBy(() =>
      mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT), { health: true }),
    );

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail:
        "This operation requires the 'data-test-quality' premium feature (not enabled on this server).",
      feature: "dataTestHealth",
      since: 67,
      tokenFeature: "data-test-quality",
      serverVersion: "v1.67.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("refuses health on a server without the run's own token for that token, before the upload", async () => {
    const UNLICENSED_67 = createServerProfile({
      edition: "ee",
      version: { kind: "release", tag: "v1.67.0", major: 67, patch: 0 },
      date: null,
      hash: null,
      tokenFeatures: {},
    });
    const { mb, capture } = clientOver([probeResponse(UNLICENSED_67)], UNLICENSED_67);

    const error = await thrownBy(() =>
      mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT), { health: true }),
    );

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "missing-token-feature",
      detail:
        "This operation requires the 'transforms-testing' premium feature (not enabled on this server).",
      feature: "dataTestAdhoc",
      since: 67,
      tokenFeature: "transforms-testing",
      serverVersion: "v1.67.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });

  it("runs without health on a server without the data-test-quality token", async () => {
    const { mb, capture } = clientOver([jsonResponse(ADHOC_RUN)], LICENSED_67);

    expect(await mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT))).toEqual(ADHOC_RUN);
    expect(capture.calls.map((call) => call.url)).toEqual([ADHOC_URL]);
  });

  it("asks for health and reads each entity's planted bugs", async () => {
    const withHealth = {
      ...ADHOC_RUN,
      health: [
        {
          subject: {
            entity_id: "aB3dE5fG7hI9jK1lM3nO5",
            name: "people summary",
            from: "archive",
            file: "collections/main/transforms/people_summary.yaml",
          },
          tests: ["Hh0bP0rS6Vm2aKZr3wqmQ"],
          status: "measured",
          enumerated: 3,
          mutants: 3,
          killed: 1,
          survived: 1,
          invalid: 1,
          catch_rate: 0.5,
          results: [
            {
              id: "drop-conjunct@4",
              operator: "drop-conjunct",
              verdict: "survived",
              diff: "--- original\n+++ mutant\n@@ -2 +2 @@\n-WHERE name IS NOT NULL\n+WHERE TRUE\n",
            },
            {
              id: "inner-to-left-join@9",
              operator: "inner-to-left-join",
              verdict: "killed",
              caught_by: [
                {
                  test_entity_id: "Hh0bP0rS6Vm2aKZr3wqmQ",
                  name: "no null ids",
                  expectations: ["no null ids"],
                },
              ],
              diff: "--- original\n+++ mutant\n@@ -3 +3 @@\n-JOIN orders\n+LEFT JOIN orders\n",
            },
            {
              id: "drop-conjunct@10.1",
              operator: "drop-conjunct",
              verdict: "invalid",
              error: { message: null },
              diff: "--- original\n+++ mutant\n@@ -4 +4 @@\n-AND id > 0\n+\n",
            },
          ],
        },
        {
          subject: { entity_id: "Gg1hI2jK3lM4nO5pQ6rS7", name: "orders", from: "instance" },
          tests: ["Zz9yX8wV7uT6sR5qP4oN3"],
          status: "not_measured",
          reason: {
            code: "baseline-not-green",
            message: "A selected test of the subject did not pass.",
          },
        },
      ],
    };
    const { mb, capture } = clientOver(
      [probeResponse(HEALTH_67), jsonResponse(withHealth)],
      HEALTH_67,
    );

    const run = await mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT), {
      health: true,
    });

    expect(run).toEqual(withHealth);
    expect(capture.calls.map((call) => call.body)).toEqual([
      null,
      {
        parts: [
          {
            name: "file",
            value: ARCHIVE_TEXT,
            filename: "archive.tgz",
            contentType: "application/gzip",
          },
          { name: "health", value: "true", filename: null, contentType: null },
        ],
      },
    ]);
  });

  it("reads an entity health couldn't plant bugs in, or ran out of time for", async () => {
    const withHealth = {
      ...ADHOC_RUN,
      health: ["mutants-failed", "time-budget"].map((code) => ({
        subject: { entity_id: "Gg1hI2jK3lM4nO5pQ6rS7", name: "orders", from: "instance" },
        tests: ["Zz9yX8wV7uT6sR5qP4oN3"],
        status: "not_measured",
        reason: { code, message: `${code} message` },
      })),
    };
    const { mb } = clientOver([probeResponse(HEALTH_67), jsonResponse(withHealth)], HEALTH_67);

    const run = await mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT), {
      health: true,
    });

    expect(run).toEqual(withHealth);
  });

  it("refuses an answer without health to a run that asked for it, as a server that ignored it", async () => {
    const { mb } = clientOver([probeResponse(HEALTH_67), jsonResponse(ADHOC_RUN)], HEALTH_67);

    const error = await thrownBy(() =>
      mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT), { health: true }),
    );

    assert(error instanceof ResponseShapeError, "expected ResponseShapeError");
    expect(error.message).toContain("health: Invalid input: expected array, received undefined");
  });

  it("reads a test that ended in error with no message", async () => {
    const noMessage = {
      status: "failed",
      results: [
        {
          test_type: "transform",
          entity_id: "Hh0bP0rS6Vm2aKZr3wqmQ",
          name: "no null ids",
          file: "collections/main/transforms/people_summary/no_null_ids.yaml",
          subject: { entity_id: "aB3dE5fG7hI9jK1lM3nO5", from: "archive" },
          status: "error",
          error: { message: null },
        },
      ],
    };
    const { mb } = clientOver([jsonResponse(noMessage)], LICENSED_67);

    expect(await mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT))).toEqual(noMessage);
  });

  it("refuses an empty pick before the request, since a request without one runs every test", async () => {
    const { mb, capture } = clientOver([], LICENSED_67);

    const error = await thrownBy(() =>
      mb.dataTest.runAdhoc(new TextEncoder().encode(ARCHIVE_TEXT), { tests: [] }),
    );

    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("tests names no test to run");
    expect(capture.calls).toEqual([]);
  });

  it("explains Metabase 66's missing route as the feature it lacks", async () => {
    const { mb, capture } = clientOver(
      [routeMissingResponse(), probeResponse(LICENSED_66)],
      LICENSED_66,
    );

    const error = await thrownBy(() => mb.dataTest.runAdhoc(new TextEncoder().encode("x")));

    assert(error instanceof CapabilityError, "expected CapabilityError");
    expect(error.developerDetail).toEqual({
      reason: "version-too-old",
      detail:
        "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
      feature: "dataTestAdhoc",
      since: 67,
      tokenFeature: "transforms-testing",
      serverVersion: "v1.66.0",
    });
    expect(capture.calls.map((call) => call.url)).toEqual([
      ADHOC_URL,
      `https://mb.example.com/metabase${PROBE_PATH}`,
    ]);
  });
});
