import { describe, expect, it } from "vitest";

import { createClient } from "../client";
import { TestFixtureCreateInput, TestFixtureUpdateInput } from "../domain/test-fixture";
import type { ClientCredentials } from "../http/transport";
import { captureFetch, jsonResponse, TEST_USER_AGENT } from "../testing/fetch-capture";
import { createServerProfile } from "../version/profile";

const CREDENTIALS: ClientCredentials = {
  url: "https://mb.example.com/metabase",
  credential: { kind: "apiKey", apiKey: "mb_wire_test_key" },
};

const SERVER = createServerProfile({
  edition: "ee",
  version: { kind: "release", tag: "v1.66.1", major: 66, patch: 1 },
  date: null,
  hash: null,
  tokenFeatures: { "transforms-testing": true },
});

const FIXTURE = {
  id: 3,
  entity_id: "fixture-entity-id-00001",
  name: "two orders",
  format: "rows",
  columns: [
    { name: "id", cast_type: "INTEGER" },
    { name: "total", cast_type: "DOUBLE PRECISION" },
  ],
  rows: [
    { id: 1, total: 9.5 },
    { id: 2, total: null },
  ],
  creator_id: 1,
  created_at: "2026-12-15T09:00:00Z",
  updated_at: "2026-12-15T09:00:00Z",
};

function client(capture: ReturnType<typeof captureFetch>) {
  return createClient(CREDENTIALS, {
    userAgent: TEST_USER_AGENT,
    fetchImpl: capture.fetch,
    server: SERVER,
  });
}

function requests(capture: ReturnType<typeof captureFetch>) {
  return capture.calls.map(({ method, url, body }) => ({ method, url, body }));
}

describe("test-fixture resource wire requests", () => {
  it("lists the fixtures in one GET of the bare array the server answers", async () => {
    const capture = captureFetch([jsonResponse([FIXTURE])]);

    expect(await client(capture).testFixture.list()).toEqual({ data: [FIXTURE], total: null });
    expect(requests(capture)).toEqual([
      { method: "GET", url: "https://mb.example.com/metabase/api/ee/test-fixture", body: null },
    ]);
  });

  it("gets a fixture by its numeric id", async () => {
    const capture = captureFetch([jsonResponse(FIXTURE)]);

    expect(await client(capture).testFixture.get(3)).toEqual(FIXTURE);
    expect(requests(capture)).toEqual([
      { method: "GET", url: "https://mb.example.com/metabase/api/ee/test-fixture/3", body: null },
    ]);
  });

  it("creates a fixture in one POST of the body its create input reads", async () => {
    const input = TestFixtureCreateInput.parse({
      name: "two orders",
      columns: FIXTURE.columns,
      rows: FIXTURE.rows,
    });
    const capture = captureFetch([jsonResponse(FIXTURE)]);

    expect(await client(capture).testFixture.create(input)).toEqual(FIXTURE);
    expect(requests(capture)).toEqual([
      {
        method: "POST",
        url: "https://mb.example.com/metabase/api/ee/test-fixture",
        body: '{"name":"two orders","columns":[{"name":"id","cast_type":"INTEGER"},{"name":"total","cast_type":"DOUBLE PRECISION"}],"rows":[{"id":1,"total":9.5},{"id":2,"total":null}]}',
      },
    ]);
  });

  it("updates only the fields the patch carries, in one PUT", async () => {
    const input = TestFixtureUpdateInput.parse({ rows: [] });
    const capture = captureFetch([jsonResponse({ ...FIXTURE, rows: [] })]);

    expect(await client(capture).testFixture.update(3, input)).toEqual({ ...FIXTURE, rows: [] });
    expect(requests(capture)).toEqual([
      {
        method: "PUT",
        url: "https://mb.example.com/metabase/api/ee/test-fixture/3",
        body: '{"rows":[]}',
      },
    ]);
  });

  it("deletes a fixture in one DELETE that answers no body", async () => {
    const capture = captureFetch([new Response(null, { status: 204 })]);

    expect(await client(capture).testFixture.delete(3)).toBeUndefined();
    expect(requests(capture)).toEqual([
      {
        method: "DELETE",
        url: "https://mb.example.com/metabase/api/ee/test-fixture/3",
        body: null,
      },
    ]);
  });
});

const WRITE_BODY = {
  name: "two orders",
  columns: [{ name: "id", cast_type: "INTEGER" }],
  rows: [{ id: 1 }],
};

describe("test-fixture write inputs", () => {
  it("refuses an unknown top-level key on create before sending", () => {
    expect(TestFixtureCreateInput.safeParse({ ...WRITE_BODY, colums: [] }).error?.issues).toEqual([
      {
        code: "unrecognized_keys",
        keys: ["colums"],
        path: [],
        message: 'Unrecognized key: "colums"',
      },
    ]);
  });

  it("refuses an unknown key inside a column on create before sending", () => {
    const body = { ...WRITE_BODY, columns: [{ name: "id", cast_type: "INTEGER", type: "x" }] };

    expect(TestFixtureCreateInput.safeParse(body).error?.issues).toEqual([
      {
        code: "unrecognized_keys",
        keys: ["type"],
        path: ["columns", 0],
        message: 'Unrecognized key: "type"',
      },
    ]);
  });

  it("refuses an unknown top-level key on update before sending", () => {
    expect(TestFixtureUpdateInput.safeParse({ rows: [], nmae: "x" }).error?.issues).toEqual([
      {
        code: "unrecognized_keys",
        keys: ["nmae"],
        path: [],
        message: 'Unrecognized key: "nmae"',
      },
    ]);
  });
});
