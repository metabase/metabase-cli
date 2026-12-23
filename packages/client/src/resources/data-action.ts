import { z } from "zod";

import {
  DATA_ACTION_COLLECTION_GATE,
  DATA_ACTION_TABLE_GATE,
  type DataAction,
  type DataActionCreateInput,
  type DataActionExecuteInput,
  DataActionExecuteResult,
  dataActionSchema,
  type DataActionUpdateInput,
} from "../domain/data-action";
import { templateTagFeatures } from "../domain/query";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import { gateTriggered } from "../version/input-gates";
import { explainer } from "../version/refusal";

// Every path parameter here is a numeric id, so no fragment needs `encodeURIComponent`.
export function dataActionResource(transport: Transport) {
  const { explain } = explainer(transport, "dataAction");

  async function readSchema(options: RequestOptions): Promise<z.ZodType<DataAction>> {
    const { features } = await transport.server(options);
    return dataActionSchema(features);
  }

  /**
   * List the unarchived data actions the caller can see, HTTP actions included for a superuser.
   * `GET /api/action` answers a bare array and leaves HTTP actions out unless `include-http` asks
   * for them, a key a server without them refuses. A profile cached before an upgrade or a license
   * change would leave them out without a word, so the server is probed afresh.
   */
  async function list(options: RequestOptions = {}): Promise<ListResult<DataAction>> {
    const { features } = await transport.verifiedServer(options);
    const data = await transport.requestParsed(z.array(dataActionSchema(features)), "/api/action", {
      ...options,
      ...(features.dataAppHttpActions && { query: { "include-http": true } }),
    });
    return { data, total: null };
  }

  /**
   * Get one data action by id, not found when archived unless it is an HTTP action. Only superusers read an HTTP
   * action, which comes with its `status`.
   */
  async function get(id: number, options: RequestOptions = {}): Promise<DataAction> {
    const schema = await readSchema(options);
    return transport.requestParsed(schema, `/api/action/${id}`, { ...options });
  }

  /**
   * Create a data action in a collection: a parameterized native query that writes to a database, or
   * an implicit action that inserts, updates, or deletes one row of a table.
   */
  async function create(
    params: DataActionCreateInput,
    options: RequestOptions = {},
  ): Promise<DataAction> {
    const query = params.type === "query" ? params.dataset_query : undefined;
    await transport.requireFeatures(templateTagFeatures(query), options);
    const schema = await readSchema(options);
    return transport.requestParsed(schema, "/api/action", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * Update a data action by id, patching only the fields the body carries. A server whose data
   * actions have no collection never moves the action, and one whose data actions need a model never
   * moves an implicit action to another table; from 58.31 it strips the undeclared key and answers as
   * if it had. So each field is refused there before the wire.
   */
  async function update(
    id: number,
    params: DataActionUpdateInput,
    options: RequestOptions = {},
  ): Promise<DataAction> {
    const tableId = "table_id" in params ? params.table_id : undefined;
    const query = "dataset_query" in params ? params.dataset_query : undefined;
    await transport.requireFeatures(
      [
        ...templateTagFeatures(query),
        ...(gateTriggered(DATA_ACTION_COLLECTION_GATE, params.collection_id)
          ? [DATA_ACTION_COLLECTION_GATE.feature]
          : []),
        ...(gateTriggered(DATA_ACTION_TABLE_GATE, tableId) ? [DATA_ACTION_TABLE_GATE.feature] : []),
      ],
      options,
    );
    const schema = await readSchema(options);
    return transport.requestParsed(schema, `/api/action/${id}`, {
      ...options,
      method: "PUT",
      body: params,
    });
  }

  /** Archive (soft-delete) a data action by id. Metabase models this as an update, not its own endpoint. */
  async function archive(id: number, options: RequestOptions = {}): Promise<DataAction> {
    return update(id, { archived: true }, options);
  }

  /** Delete a data action by id, removing it and the dashboard buttons that run it. */
  async function remove(id: number, options: RequestOptions = {}): Promise<void> {
    await transport.requestRaw(`/api/action/${id}`, {
      ...options,
      method: "DELETE",
      expectContentType: "binary",
    });
  }

  /** Execute a data action by id with parameter values keyed by parameter id. */
  async function execute(
    id: number,
    params: DataActionExecuteInput,
    options: RequestOptions = {},
  ): Promise<DataActionExecuteResult> {
    return transport.requestParsed(DataActionExecuteResult, `/api/action/${id}/execute`, {
      ...options,
      method: "POST",
      body: params,
    });
  }

  return {
    list,
    get,
    create: explain("create", create),
    update,
    archive,
    delete: remove,
    execute,
  };
}
