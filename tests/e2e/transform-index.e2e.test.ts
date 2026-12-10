import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { Transform, TransformCompact } from "@metabase/client/domain/transform";
import {
  type TransformIndexDefinition,
  TransformIndexRequest,
  TransformIndexRequestCompact,
} from "@metabase/client/domain/transform-index";
import { createTransport, type Transport } from "@metabase/client/http/transport";
import { parseJson } from "@metabase/client/json";

import {
  TransformIndexListEnvelope,
  type TransformIndexListEnvelope as TransformIndexListEnvelopeJson,
} from "../../packages/cli/src/commands/transform-index/list";
import { USER_AGENT } from "../../packages/cli/src/core/user-agent";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorMessage } from "./cli-error";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import { requireServer } from "./server-gate";

const INDEX_NAME = "e2e_indexed_one_idx";
const MISSING_TRANSFORM_ID = 9_999_999;

const PROSE = expect.any(String);

const NAME_FIELD = {
  name: "name",
  "display-name": PROSE,
  type: "string",
  required: true,
};

const COLUMNS_FIELD = {
  name: "columns",
  "display-name": PROSE,
  description: PROSE,
  type: "columns",
  required: true,
};

const NAMED_COLUMNS_METHOD = {
  "display-name": PROSE,
  description: PROSE,
  lifecycle: "standalone",
  fields: [NAME_FIELD, COLUMNS_FIELD],
};

const DEFINITION: TransformIndexDefinition = {
  kind: "btree",
  name: INDEX_NAME,
  columns: [{ name: "one" }],
};

const TRANSFORM_BODY = {
  name: "e2e_indexed",
  source: {
    type: "query",
    query: {
      type: "native",
      database: SEEDED.warehouseDbId,
      native: { query: "SELECT 1 AS one, 'a' AS label" },
    },
  },
  target: { type: "table", database: SEEDED.warehouseDbId, schema: "public", name: "e2e_indexed" },
};

const skipReason = requireServer("transform-index › transform-index e2e", [
  "transformIndexes",
  "transforms",
]);

describe.skipIf(skipReason !== null)("transform-index e2e", () => {
  let bootstrap: E2EBootstrap;
  let adminClient: Transport;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    bootstrap = await readBootstrap();
    adminClient = createTransport(
      { url: bootstrap.baseUrl, credential: { kind: "apiKey", apiKey: bootstrap.adminApiKey } },
      { userAgent: USER_AGENT },
    );
  });

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function cli(args: string[], stdin?: string) {
    const configHome = await mkTempConfigHome();
    tempDirs.push(configHome);
    return runCli({
      args,
      ...(stdin === undefined ? {} : { stdin }),
      configHome,
      env: { MB_URL: bootstrap.baseUrl, MB_API_KEY: bootstrap.adminApiKey },
    });
  }

  async function createTransform(): Promise<number> {
    const result = await cli(["transform", "create", "--json"], JSON.stringify(TRANSFORM_BODY));
    expect(result.exitCode, result.stderr).toBe(0);
    return parseJson(result.stdout, TransformCompact).id;
  }

  // The CLI lists index requests but does not create them, so the suite asks the server directly.
  async function requestIndex(transformId: number): Promise<TransformIndexRequestCompact> {
    const created = await adminClient.requestParsed(TransformIndexRequest, "/api/index/request", {
      method: "POST",
      body: { transform_id: transformId, structured: DEFINITION },
    });
    return TransformIndexRequestCompact.parse(created);
  }

  async function listIndexes(transformId: number): Promise<TransformIndexListEnvelopeJson> {
    const result = await cli([
      "transform-index",
      "list",
      "--transform-id",
      String(transformId),
      "--json",
    ]);
    expect(result.exitCode, result.stderr).toBe(0);
    return parseJson(result.stdout, TransformIndexListEnvelope);
  }

  it("reports no indexes and a readable warehouse for a transform never run", async () => {
    const transformId = await createTransform();

    expect(await listIndexes(transformId)).toEqual({
      data: [],
      returned: 0,
      offset: 0,
      total: 0,
      has_more: false,
      next_offset: null,
      warehouse_error: null,
    });
  });

  it("reports a requested index as managed and not yet in the warehouse", async () => {
    const transformId = await createTransform();
    const request = await requestIndex(transformId);

    expect(await listIndexes(transformId)).toEqual({
      data: [
        {
          name: INDEX_NAME,
          kind: "btree",
          key_columns: ["one"],
          is_unique: false,
          is_primary: false,
          is_valid: false,
          metabase_managed: true,
          present_in_warehouse: false,
          request: {
            id: request.id,
            transform_id: transformId,
            index_name: INDEX_NAME,
            status: "create-pending",
            error_message: null,
          },
        },
      ],
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      warehouse_error: null,
    });
  });

  it("reports a requested index as built in the warehouse once the transform runs", async () => {
    const transformId = await createTransform();
    const request = await requestIndex(transformId);

    const run = await cli(["transform", "run", String(transformId), "--wait", "--json"]);
    expect(run.exitCode, run.stderr).toBe(0);

    expect(await listIndexes(transformId)).toEqual({
      data: [
        {
          name: INDEX_NAME,
          kind: "btree",
          key_columns: ["one"],
          is_unique: false,
          is_primary: false,
          is_valid: true,
          metabase_managed: true,
          present_in_warehouse: true,
          request: { ...request, status: "succeeded" },
        },
      ],
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
      warehouse_error: null,
    });
  });

  it("offers the kinds of index the Postgres output table can have on the transform's detail", async () => {
    const transformId = await createTransform();

    const result = await cli(["transform", "get", String(transformId), "--full", "--json"]);

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, Transform).requestable_indexes).toEqual({
      btree: {
        "display-name": PROSE,
        description: PROSE,
        lifecycle: "standalone",
        fields: [
          NAME_FIELD,
          { name: "unique", "display-name": PROSE, description: PROSE, type: "boolean" },
          { ...COLUMNS_FIELD, directions: true },
        ],
      },
      gin: NAMED_COLUMNS_METHOD,
      gist: NAMED_COLUMNS_METHOD,
      brin: NAMED_COLUMNS_METHOD,
    });
  });

  it("fails fast with ConfigError on a non-integer --transform-id", async () => {
    const result = await cli(["transform-index", "list", "--transform-id", "abc", "--json"]);

    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toContain(
      'invalid --transform-id: "abc" (expected integer)',
    );
    expect(result.stdout).toBe("");
  });

  it("is a 404 for an id no transform has", async () => {
    const result = await cli([
      "transform-index",
      "list",
      "--transform-id",
      String(MISSING_TRANSFORM_ID),
      "--json",
    ]);

    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe(
      `Not found: GET /api/index?transform-id=${MISSING_TRANSFORM_ID}.`,
    );
    expect(result.stdout).toBe("");
  });
});
