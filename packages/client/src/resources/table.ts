import { z } from "zod";

import {
  DATA_AUTHORITY_WITHDRAWAL_GATE,
  DATA_LAYER_MEDALLION_GATE,
  DATA_LAYER_TIER_GATE,
  DATA_LAYER_WITHDRAWAL_GATE,
  Table,
  type TableBulkEditInput,
  type TableBulkEditResult,
  type TableDataLayer,
  TableDataLayerTier,
  type TableDataSource,
  type TableForeignKey,
  tableForeignKeySchema,
  TableQueryMetadata,
  type TableFieldValuesResult,
  type TableSchemaSyncResult,
  tableSchema,
  type TableSelectionResult,
  TableSelectors,
  type TableUpdateInput,
  VISIBILITY_TYPE_GATE,
  withoutPublicationFlags,
} from "../domain/table";
import type { UploadUpdateAction, UploadUpdateResult } from "../domain/upload";
import { PartialWriteError } from "../errors";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import type { FeatureName, Features } from "../version/features";
import { CapabilityError } from "../version/capability-error";
import { gateTriggered, type InputGate } from "../version/input-gates";
import { explainer, type ParameterRequirement } from "../version/refusal";
import { checkFeatures, supersedingFeature } from "../version/requirement-check";

import { buildCsvFormData, type CsvFile } from "./csv-upload";
import { fetchOptionalParsed } from "./optional-parsed";
import { parseRequestBody } from "./request-body";

// What an update answers on a server before `tablePublishedByCollection`: the table with the
// collection it is in, which is how a write of `collection_id` is checked.
const TableCollectionWireV58 = z.object({ collection_id: z.number().int().nullable() });

function tableUpdateAnswerV58(features: Features) {
  return z.intersection(TableCollectionWireV58, tableSchema(Table, features));
}
type TableUpdateAnswerV58 = z.infer<ReturnType<typeof tableUpdateAnswerV58>>;

const SyncSchemaResponse = z.object({ status: z.literal("ok") });
const FieldValuesResponse = z.object({ status: z.literal("success") });
const BulkEditResponse = z.object({});

const BULK_EDIT_PATH = "/api/data-studio/table/edit";
const BULK_SYNC_SCHEMA_PATH = "/api/data-studio/table/sync-schema";
const BULK_RESCAN_VALUES_PATH = "/api/data-studio/table/rescan-values";
const BULK_DISCARD_VALUES_PATH = "/api/data-studio/table/discard-values";

export interface TableListParams {
  term?: string | undefined;
  "visibility-type"?: string | undefined;
  "data-layer"?: TableDataLayer | undefined;
  "data-source"?: TableDataSource | undefined;
  "owner-user-id"?: number | undefined;
  "owner-email"?: string | undefined;
  "orphan-only"?: boolean | undefined;
  "unused-only"?: boolean | undefined;
  "published-only"?: boolean | undefined;
  "can-query"?: boolean | undefined;
  "can-write"?: boolean | undefined;
  "include-transform-targets"?: boolean | undefined;
}

// Older servers leave the query map open and drop a filter they do not know without a word, so a
// filter that arrived after the oldest supported major is refused by name before the wire. Every
// server applies such a filter only when it is `true`, so a `false` one reads the same dropped or
// not and needs no feature.
const LIST_PARAM_FEATURES: ReadonlyArray<readonly [keyof TableListParams, FeatureName]> = [
  ["can-query", "tableListAccessFilters"],
  ["can-write", "tableListAccessFilters"],
  ["include-transform-targets", "tableListTransformTargets"],
  ["unused-only", "tableUnusedFilter"],
  ["published-only", "tableListPublishedFilter"],
];

function listParamFeatures(params: TableListParams): FeatureName[] {
  return LIST_PARAM_FEATURES.filter(([param]) => params[param] === true).map(
    ([, feature]) => feature,
  );
}

// A server older than the tier vocabulary rejects a tier name for `data_layer`, and one past
// `tableDataLayerWithdrawal` a `null`, with a 400 naming the field. The bulk edit's body takes tier
// names alone.
function dataLayerFeatures(
  gates: readonly InputGate[],
  value: TableDataLayer | null | undefined,
): ParameterRequirement[] {
  return gates
    .filter((gate) => gateTriggered(gate, value))
    .map((gate) => ({ feature: gate.feature, fields: ["data_layer"] }));
}

const UPLOAD_UPDATE_PATHS: Record<UploadUpdateAction, string> = {
  append: "append-csv",
  replace: "replace-csv",
};

export function tableResource(transport: Transport) {
  const { explain } = explainer(transport, "table");

  /**
   * List every table the caller can see, across all databases. `term` matches names and display
   * names; `can-query` and `can-write` keep only the tables the caller may query or edit the
   * metadata of; `include-transform-targets` adds tables a transform writes to; `unused-only` keeps
   * tables nothing depends on; `published-only` keeps tables published to the library;
   * `data-layer` keeps the tables whose `data_layer` reads as that layer.
   */
  async function list(
    params: TableListParams = {},
    options: RequestOptions = {},
  ): Promise<ListResult<Table>> {
    if (params["visibility-type"] !== undefined) {
      await refuseWithoutVisibilityType(
        'The visibility-type filter is gone from this server, which drops it unread and lists every table; a hidden table is one in data-layer "hidden".',
        options,
      );
    }
    await transport.requireFeatures(listParamFeatures(params), options);
    const { features } = await transport.server(options);
    const layer = params["data-layer"];
    // A server with `tableVisibilityType` filters on the layer it stores, which for a table hidden
    // through `visibility_type` is not the layer the table reads as, so the tables read are
    // filtered instead. `GET /api/table` is unpaged, so nothing is left unread.
    const layerFilteredHere = features.tableVisibilityType && layer !== undefined;
    if (layerFilteredHere) {
      await refuseForeignListLayer(layer, options);
    }
    // `GET /api/table` answers a bare array rather than a `{ data, total }` envelope, so the count a
    // caller reads off `ListResult` is the array's own length and the server reports none.
    const tables = z.array(tableSchema(Table, features));
    const answered = await transport.requestParsed(tables, "/api/table", {
      ...options,
      query: {
        term: params.term,
        "visibility-type": params["visibility-type"],
        "data-layer": layerFilteredHere ? undefined : layer,
        "data-source": params["data-source"],
        "owner-user-id": params["owner-user-id"],
        "owner-email": params["owner-email"],
        "orphan-only": params["orphan-only"],
        "unused-only": params["unused-only"],
        "published-only": params["published-only"],
        "can-query": params["can-query"],
        "can-write": params["can-write"],
        "include-transform-targets": params["include-transform-targets"],
      },
    });
    const data = layerFilteredHere
      ? answered.filter((table) => table.data_layer === layer)
      : answered;
    return { data, total: null };
  }

  // The server judges a layer name it is sent against its own vocabulary and answers 400 naming
  // it; one filtered here is judged here, so a name the server does not speak is refused rather
  // than matching no table.
  async function refuseForeignListLayer(
    layer: TableDataLayer,
    options: RequestOptions,
  ): Promise<void> {
    if (gateTriggered(DATA_LAYER_TIER_GATE, layer)) {
      await transport.requireFeatures([DATA_LAYER_TIER_GATE.feature], options);
      return;
    }
    await refuseMedallionLayer(layer, `data-layer "${layer}"`, "no table reads as it", options);
  }

  /** Get one table by id, without its fields. */
  async function get(id: number, options: RequestOptions = {}): Promise<Table> {
    const { features } = await transport.server(options);
    return transport.requestParsed(tableSchema(Table, features), `/api/table/${id}`, {
      ...options,
    });
  }

  /** Update a table by id, patching only the fields the body carries. */
  async function update(
    id: number,
    params: TableUpdateInput,
    options: RequestOptions = {},
  ): Promise<Table> {
    if (gateTriggered(VISIBILITY_TYPE_GATE, params.visibility_type)) {
      await refuseWithoutVisibilityType(
        'The visibility_type key is gone from this server, which drops it from an update unread; a table is hidden by data_layer "hidden".',
        options,
      );
    }
    // A server that names tiers maps a medallion name onto one on update without a word, and for
    // `copper` leaves the table visible while storing it hidden. A tier name on an older server is
    // that server's own 400.
    await refuseMedallionLayer(
      params.data_layer,
      `data_layer "${params.data_layer}"`,
      "would map it onto one of those without a word",
      options,
    );
    await requireDataAuthorityNull(params.data_authority, options);
    const path = `/api/table/${id}`;
    const put = <T>(schema: z.ZodType<T>) =>
      transport.requestParsed(schema, path, { ...options, method: "PUT", body: params });
    const { features } = await transport.server(options);
    // A server from `tablePublishedByCollection` writes `collection_id` or refuses the update with a
    // 400, and answers without it, so only an older server's answer is checked for the move.
    if (params.collection_id === undefined || features.tablePublishedByCollection) {
      return put(tableSchema(Table, features));
    }
    const answered = await put(tableUpdateAnswerV58(features));
    assertCollectionWritten(path, params.collection_id, answered);
    const table: Table = answered;
    return withoutPublicationFlags(table);
  }

  // A server past `tableVisibilityType` drops `visibility_type` from an update, and the list filter
  // on it, without a word and answers as if it had applied it, so the call is refused by name.
  // `reason` follows the rule's own sentence, which names the last major holding it.
  async function refuseWithoutVisibilityType(
    reason: string,
    options: RequestOptions,
  ): Promise<void> {
    const profile = await transport.preflightServer(options);
    if (profile === null) {
      return;
    }
    const failure = checkFeatures([VISIBILITY_TYPE_GATE.feature], profile);
    if (failure !== null) {
      const detail = `${failure.detail} ${reason}`;
      transport.refuseBeforeSending(new CapabilityError({ ...failure, detail }));
    }
  }

  // A medallion name, which a server that names tiers takes out of its vocabulary, is refused by
  // value before the wire. `subject` names the value as the request carries it, and `consequence`
  // says what the server would do with it.
  async function refuseMedallionLayer(
    value: TableDataLayer | null | undefined,
    subject: string,
    consequence: string,
    options: RequestOptions,
  ): Promise<void> {
    if (!gateTriggered(DATA_LAYER_MEDALLION_GATE, value)) {
      return;
    }
    const profile = await transport.preflightServer(options);
    if (profile === null) {
      return;
    }
    const tiers = TableDataLayerTier.options.join(", ");
    const detail = `${subject} is a medallion name; this server names a table's layer ${tiers} and ${consequence}`;
    const failure = supersedingFeature(DATA_LAYER_MEDALLION_GATE.feature, profile, detail);
    if (failure !== null) {
      transport.refuseBeforeSending(new CapabilityError(failure));
    }
  }

  /** Get a table by id with its fields hydrated — the metadata the query builder runs on. */
  async function queryMetadata(
    id: number,
    options: RequestOptions = {},
  ): Promise<TableQueryMetadata> {
    const { features } = await transport.server(options);
    return transport.requestParsed(
      tableSchema(TableQueryMetadata, features),
      `/api/table/${id}/query_metadata`,
      { ...options },
    );
  }

  /**
   * Get every foreign key whose destination is a field of this table. A table with no active
   * fields answers no content, which is the same empty list.
   */
  async function fks(
    id: number,
    options: RequestOptions = {},
  ): Promise<ListResult<TableForeignKey>> {
    const { features } = await transport.server(options);
    const data = await fetchOptionalParsed(
      transport,
      `/api/table/${id}/fks`,
      z.array(tableForeignKeySchema(features)),
      { ...options },
    );
    return { data: data ?? [], total: null };
  }

  /**
   * Trigger a sync of this table: its columns, their fingerprints and its cached field values. It
   * never discovers new tables. The sync runs after the call returns; a warehouse the server cannot
   * connect to is a 422.
   */
  async function syncSchema(
    id: number,
    options: RequestOptions = {},
  ): Promise<TableSchemaSyncResult> {
    const ack = await transport.requestParsed(SyncSchemaResponse, `/api/table/${id}/sync_schema`, {
      ...options,
      method: "POST",
    });
    return { id, status: ack.status };
  }

  /**
   * Trigger an update of the field values of every eligible field of this table that already has a
   * cached set. The scan runs after the call returns.
   */
  async function rescanValues(
    id: number,
    options: RequestOptions = {},
  ): Promise<TableFieldValuesResult> {
    const ack = await transport.requestParsed(
      FieldValuesResponse,
      `/api/table/${id}/rescan_values`,
      { ...options, method: "POST" },
    );
    return { id, status: ack.status };
  }

  /**
   * Discard the cached field values of every field of this table, custom display values included.
   * No scan recreates a discarded set; the server rebuilds it, without the display values, the next
   * time the field's values are read.
   */
  async function discardValues(
    id: number,
    options: RequestOptions = {},
  ): Promise<TableFieldValuesResult> {
    const ack = await transport.requestParsed(
      FieldValuesResponse,
      `/api/table/${id}/discard_values`,
      { ...options, method: "POST" },
    );
    return { id, status: ack.status };
  }

  /**
   * Set the same metadata on every table the selectors pick out. A table stored in the `hidden`
   * data layer that the edit moves out of it is re-synced after the call returns; a server with
   * `tableVisibilityType` stores another layer for a table it hides through `visibility_type`. The
   * server answers the same whether or not the selectors matched a table.
   */
  async function bulkEdit(
    params: TableBulkEditInput,
    options: RequestOptions = {},
  ): Promise<TableBulkEditResult> {
    await requireDataAuthorityNull(params.data_authority, options);
    await transport.requestParsed(BulkEditResponse, BULK_EDIT_PATH, {
      ...options,
      method: "POST",
      body: params,
    });
    return { accepted: true, ...params };
  }

  // A server that keeps `data_authority` on the table itself, where the column is NOT NULL, has no
  // `null` to store: the single-table update and the bulk edit both hand it to that column, and
  // the database fails the write as a bare 500, or an app database that coerces NULL stores
  // something other than a withdrawal. Neither names the cause, so it is refused here.
  async function requireDataAuthorityNull(
    value: TableUpdateInput["data_authority"],
    options: RequestOptions,
  ): Promise<void> {
    if (gateTriggered(DATA_AUTHORITY_WITHDRAWAL_GATE, value)) {
      await transport.requireFeatures([DATA_AUTHORITY_WITHDRAWAL_GATE.feature], options);
    }
  }

  // The selector endpoints answer no body, whether or not the selectors matched a table, so a
  // malformed selector is refused here rather than acknowledged as a selection of nothing.
  async function postSelection(
    path: string,
    selectors: TableSelectors,
    options: RequestOptions,
  ): Promise<TableSelectionResult> {
    const body = parseRequestBody(TableSelectors, selectors, "table selectors");
    await transport.requestRaw(path, {
      ...options,
      method: "POST",
      body,
      expectContentType: "binary",
    });
    return { accepted: true, ...body };
  }

  /**
   * Trigger a sync of every table the selectors pick out: its columns, their fingerprints and its
   * cached field values. Every database behind them must answer a connection test first, or the
   * call is a 422; the syncs run after it returns.
   */
  async function bulkSyncSchema(
    selectors: TableSelectors,
    options: RequestOptions = {},
  ): Promise<TableSelectionResult> {
    return postSelection(BULK_SYNC_SCHEMA_PATH, selectors, options);
  }

  /**
   * Trigger a field-values rescan of every table the selectors pick out, refreshing the sets that
   * are already cached. The scans run after the call returns.
   */
  async function bulkRescanValues(
    selectors: TableSelectors,
    options: RequestOptions = {},
  ): Promise<TableSelectionResult> {
    return postSelection(BULK_RESCAN_VALUES_PATH, selectors, options);
  }

  /**
   * Discard the cached field values of every table the selectors pick out, custom display values
   * included. No scan recreates a discarded set.
   */
  async function bulkDiscardValues(
    selectors: TableSelectors,
    options: RequestOptions = {},
  ): Promise<TableSelectionResult> {
    return postSelection(BULK_DISCARD_VALUES_PATH, selectors, options);
  }

  async function updateFromCsv(
    id: number,
    action: UploadUpdateAction,
    file: CsvFile,
    options: RequestOptions,
  ): Promise<UploadUpdateResult> {
    await transport.requestRaw(`/api/table/${id}/${UPLOAD_UPDATE_PATHS[action]}`, {
      ...options,
      method: "POST",
      body: buildCsvFormData(file),
      expectContentType: "binary",
    });
    return { table_id: id, action };
  }

  /**
   * Inserts the rows of an uploaded CSV file into the table identified by `id`. The table must have
   * been created by uploading a CSV file.
   *
   * The file may be at most 50 MB; larger uploads are rejected with a 413 response.
   */
  async function appendCsv(
    id: number,
    file: CsvFile,
    options: RequestOptions = {},
  ): Promise<UploadUpdateResult> {
    return updateFromCsv(id, "append", file, options);
  }

  /**
   * Replaces the contents of the table identified by `id` with the rows of an uploaded CSV file.
   * The table must have been created by uploading a CSV file.
   *
   * The file may be at most 50 MB; larger uploads are rejected with a 413 response.
   */
  async function replaceCsv(
    id: number,
    file: CsvFile,
    options: RequestOptions = {},
  ): Promise<UploadUpdateResult> {
    return updateFromCsv(id, "replace", file, options);
  }

  return {
    list,
    get,
    update: explain("update", update, (_id, params) =>
      dataLayerFeatures([DATA_LAYER_TIER_GATE, DATA_LAYER_WITHDRAWAL_GATE], params.data_layer),
    ),
    queryMetadata,
    fks,
    syncSchema,
    rescanValues,
    discardValues,
    bulkEdit: explain("bulkEdit", bulkEdit, (params) =>
      dataLayerFeatures([DATA_LAYER_WITHDRAWAL_GATE], params.data_layer),
    ),
    bulkSyncSchema: explain("bulkSyncSchema", bulkSyncSchema),
    bulkRescanValues: explain("bulkRescanValues", bulkRescanValues),
    bulkDiscardValues: explain("bulkDiscardValues", bulkDiscardValues),
    appendCsv,
    replaceCsv,
  };
}

// A server whose update predates publishing a table takes `collection_id` in its open body, leaves
// it out of the columns it writes, and answers 200 with the table where it was. Which servers do
// is a matter of patch release, not major, so the table the server answers is the judge.
function assertCollectionWritten(
  path: string,
  requested: number,
  table: TableUpdateAnswerV58,
): void {
  if (table.collection_id === requested) {
    return;
  }
  throw new PartialWriteError(
    `the server applied the rest of the update to table ${table.id} but not collection_id: ${describeCollection(table.collection_id)}, because this server does not move a table to a collection through an update`,
    {
      method: "PUT",
      path,
      field: "collection_id",
      requested,
      answered: { kind: "reported", value: table.collection_id },
    },
  );
}

function describeCollection(collectionId: number | null): string {
  if (collectionId === null) {
    return "the table stays in no collection";
  }
  return `the table stays in collection ${collectionId}`;
}
