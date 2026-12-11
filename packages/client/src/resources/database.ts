import { z } from "zod";

import {
  Database,
  type DatabaseCreateInput,
  databaseSchema,
  type DatabaseGetInclude,
  type DatabaseListInclude,
  type DatabaseSyncResult,
  type DatabaseUpdateInput,
  DatabaseWithSettings,
} from "../domain/database";
import { Table, tableSchema } from "../domain/table";
import type { RequestOptions, Transport } from "../http/transport";
import type { ListResult } from "../list";
import { checkSchedule, type PollOptions, pollUntil } from "../poll";
import { combineAborts } from "../signal";
import type { Features } from "../version/features";
import { explainer } from "../version/refusal";

// `GET /api/database` is the one Metabase list endpoint that wraps its rows in a `{ data, total }`
// envelope and reports a real server count, so `ListResult.total` carries the server's number rather
// than the length of the rows in hand.
function databaseApiList(features: Features) {
  return z
    .object({
      data: z.array(databaseSchema(features)),
      total: z.number().int().nonnegative(),
    })
    .loose();
}

// The sync and rescan endpoints queue background work and answer a bare acknowledgement, so the id a
// caller reads back off the result is the one it asked about.
const DatabaseTaskAck = z.object({ status: z.literal("ok") });

const DatabaseApiSchemaList = z.array(z.string());

const SYNC_COMPLETE = "complete";

export interface DatabaseListParams {
  include?: DatabaseListInclude | undefined;
  saved?: boolean | undefined;
}

export interface DatabaseGetParams {
  include?: DatabaseGetInclude | undefined;
}

// Presence of `wait` is the choice to block: the schedule is the caller's, the terminal condition is
// the server's.
export interface DatabaseSyncSchemaParams {
  wait?: PollOptions<Database> | undefined;
}

export function databaseResource(transport: Transport) {
  const { explain } = explainer(transport, "database");

  /**
   * List databases. `include` hydrates each database's tables; `saved` adds the Saved Questions
   * virtual database, on a server with `savedQuestionsDatabase`, while nested queries are on and
   * some saved question can be a query's source; otherwise the list holds the real ones alone.
   */
  async function list(
    params: DatabaseListParams = {},
    options: RequestOptions = {},
  ): Promise<ListResult<Database>> {
    // A server without the virtual database drops `saved` unread and lists the real ones alone.
    if (params.saved === true) {
      await transport.requireFeatures(["savedQuestionsDatabase"], options);
    }
    const { features } = await transport.server(options);
    const response = await transport.requestParsed(databaseApiList(features), "/api/database", {
      ...options,
      query: { include: params.include, saved: params.saved },
    });
    return { data: response.data, total: response.total };
  }

  /** Get one database by id. `include` hydrates its tables, and `tables.fields` their fields too. */
  async function get(
    id: number,
    params: DatabaseGetParams = {},
    options: RequestOptions = {},
  ): Promise<Database> {
    const { features } = await transport.server(options);
    return transport.requestParsed(databaseSchema(features), `/api/database/${id}`, {
      ...options,
      query: { include: params.include },
    });
  }

  /**
   * Add a database connection. Admins only. The server tests the connection first and refuses one
   * it cannot open; once saved, the database starts its first sync.
   */
  async function create(
    params: DatabaseCreateInput,
    options: RequestOptions = {},
  ): Promise<Database> {
    return transport.requestParsed(Database, "/api/database", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /** Update a database's settings by id; the server merges them into the ones it holds. */
  async function update(
    id: number,
    params: DatabaseUpdateInput,
    options: RequestOptions = {},
  ): Promise<DatabaseWithSettings> {
    return transport.requestParsed(DatabaseWithSettings, `/api/database/${id}`, {
      ...options,
      method: "PUT",
      body: params,
    });
  }

  /** List the schema names in a database. */
  async function schemas(id: number, options: RequestOptions = {}): Promise<ListResult<string>> {
    const data = await transport.requestParsed(
      DatabaseApiSchemaList,
      `/api/database/${id}/schemas`,
      { ...options },
    );
    return { data, total: null };
  }

  /** List the tables one schema of a database holds. */
  async function schemaTables(
    id: number,
    schema: string,
    options: RequestOptions = {},
  ): Promise<ListResult<Table>> {
    const { features } = await transport.server(options);
    const data = await transport.requestParsed(
      z.array(tableSchema(Table, features)),
      `/api/database/${id}/schema/${encodeURIComponent(schema)}`,
      { ...options },
    );
    return { data, total: null };
  }

  /**
   * Trigger a manual schema sync for a database. The endpoint queues the sync and returns at once;
   * pass `wait` to poll the database until it reports its initial sync complete.
   */
  async function syncSchema(
    id: number,
    params: DatabaseSyncSchemaParams = {},
    options: RequestOptions = {},
  ): Promise<DatabaseSyncResult> {
    checkSchedule(params.wait);
    const ack = await transport.requestParsed(DatabaseTaskAck, `/api/database/${id}/sync_schema`, {
      ...options,
      method: "POST",
    });
    const wait = params.wait;
    if (wait === undefined) {
      return { id, status: ack.status };
    }
    const database = await pollUntil(
      async (signal) =>
        transport.requestParsed(Database, `/api/database/${id}`, { ...options, signal }),
      (candidate) => candidate.initial_sync_status === SYNC_COMPLETE,
      { ...wait, signal: combineAborts(wait.signal, options.signal, transport.signal) },
    );
    return { id, status: ack.status, initial_sync_status: database.initial_sync_status ?? null };
  }

  /** Trigger a rescan of the cached field values across a database. */
  async function rescanValues(
    id: number,
    options: RequestOptions = {},
  ): Promise<DatabaseSyncResult> {
    const ack = await transport.requestParsed(
      DatabaseTaskAck,
      `/api/database/${id}/rescan_values`,
      { ...options, method: "POST" },
    );
    return { id, status: ack.status };
  }

  /**
   * Turn a database into a stub; superusers only. Its connection details and the secrets they
   * hold are deleted and it is no longer synced, while its tables, fields and the content built on
   * them stay. Answers the database as `get` does without `include`, and a stub stays one. The
   * server refuses the Sample Database, the audit database, an attached data warehouse and a
   * database in database routing with 400, and a database a workspace holds in any status but
   * `unprovisioned` with 409. Connection details sent with `PUT /api/database/:id` make it a
   * database to sync again.
   */
  async function stub(id: number, options: RequestOptions = {}): Promise<Database> {
    return transport.requestParsed(Database, `/api/database/${id}/stub`, {
      ...options,
      method: "POST",
    });
  }

  return {
    list,
    get,
    create,
    update,
    schemas,
    schemaTables,
    syncSchema,
    rescanValues,
    stub: explain("stub", stub),
  };
}
