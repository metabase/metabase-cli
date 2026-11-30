import { describe, expect, it } from "vitest";

import { createClient } from "../client";
import type { ClientCredentials } from "../http/transport";
import { captureFetch, jsonResponse, TEST_USER_AGENT } from "../testing/fetch-capture";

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

const ANSWER = {
  format_version: 1,
  database: "warehouse",
  engine: "postgres",
  batches: [{ type: "tables", tables: [{ name: "orders", newer_key: { a: 1 } }] }],
  next: { page: 2, opaque: ["x"] },
};

const COUNTS = {
  values_dropped: 0,
  tables_skipped: 0,
  left_out: 0,
  database_updated: 0,
  tables_inserted: 1,
  tables_existing: 0,
  fields_inserted: 2,
  fks_set: 0,
  row_counts_set: 0,
  field_values_inserted: 0,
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
  it("posts the receiver's database id and cursor to request", async () => {
    const { mb, capture } = clientOver([
      jsonResponse({ database: "warehouse", engine: "postgres", format_versions: [1] }),
    ]);

    const request = await mb.metadataSync.request({ database_id: 3, after: { page: 2 } });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/warehouse/metadata/request",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: '{"database_id":3,"after":{"page":2}}',
      },
    ]);
    expect(request).toEqual({ database: "warehouse", engine: "postgres", format_versions: [1] });
  });

  it("sends a request on to changes with the keys a newer receiver added", async () => {
    const { mb, capture } = clientOver([jsonResponse(ANSWER)]);

    await mb.metadataSync.changes({
      database: "warehouse",
      engine: "postgres",
      format_versions: [1],
      schema_filters: { "schema-filters-type": "inclusion" },
    });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/warehouse/metadata/changes",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: '{"database":"warehouse","engine":"postgres","format_versions":[1],"schema_filters":{"schema-filters-type":"inclusion"}}',
      },
    ]);
  });

  it("posts the answer to apply as it came and reads the next cursor", async () => {
    const { mb, capture } = clientOver([jsonResponse({ next: { page: 3 }, counts: COUNTS })]);

    const applied = await mb.metadataSync.apply({ database_id: 3, response: ANSWER });

    expect(capture.calls).toEqual([
      {
        url: "https://mb.example.com/metabase/api/warehouse/metadata/apply",
        method: "POST",
        headers: JSON_REQUEST_HEADERS,
        body: JSON.stringify({ database_id: 3, response: ANSWER }),
      },
    ]);
    expect(applied).toEqual({ next: { page: 3 }, counts: COUNTS });
  });
});
