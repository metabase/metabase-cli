import { z } from "zod";

import { CardQueryResult } from "../domain/card";
import { CompiledQuery, type QueryMetadata, queryMetadataSchema } from "../domain/dataset";
import {
  CSV_BYTE_ORDER_MARK_FEATURE,
  DatasetQuery,
  type ExportFormat,
  ExternalQuery,
  templateTagFeatures,
  type VisualizationSettings,
} from "../domain/query";
import type { RequestOptions, Transport } from "../http/transport";
import { explainer } from "../version/refusal";
import { assertPivotedExport } from "./pivot-export";

export interface DatasetNativeParams {
  pretty?: boolean | undefined;
}

export interface DatasetExportParams {
  query: DatasetQuery;
  visualization_settings?: VisualizationSettings | undefined;
  format_rows: boolean;
  pivot_results: boolean;
  csv_include_bom: boolean;
}

const ExternalQueryEnvelope = z.object({ query: ExternalQuery });
const InstanceQueryEnvelope = z.object({ query: DatasetQuery });

export function datasetResource(transport: Transport) {
  const { explain } = explainer(transport, "dataset");

  /**
   * Run an ad-hoc query and return its result envelope. The body is a whole query — MBQL 5, legacy
   * MBQL, or native — rather than a reference to a saved one, so nothing here is a card.
   */
  async function query(body: unknown, options: RequestOptions = {}): Promise<CardQueryResult> {
    return transport.requestParsed(CardQueryResult, "/api/dataset", {
      ...options,
      method: "POST",
      readOnly: true,
      body,
    });
  }

  /**
   * Fetch a native version of an MBQL query. `pretty` rides in the same body as the query and
   * defaults server-side to true.
   */
  async function native(
    datasetQuery: DatasetQuery,
    params: DatasetNativeParams = {},
    options: RequestOptions = {},
  ): Promise<CompiledQuery> {
    return transport.requestParsed(CompiledQuery, "/api/dataset/native", {
      ...options,
      method: "POST",
      readOnly: true,
      body: { ...datasetQuery, pretty: params.pretty },
    });
  }

  /**
   * Get all of the required query metadata for an ad-hoc query: the databases, tables, cards,
   * fields and snippets it references. `{ settings: { "include-sensitive-fields": true } }` inside the query
   * widens the field filter. A field filter or temporal-unit tag naming its column only by
   * `field-id` is refused before the wire on a server without `templateTagFieldId`, which reads no
   * column from it and answers without a word.
   */
  async function queryMetadata(
    datasetQuery: DatasetQuery,
    options: RequestOptions = {},
  ): Promise<QueryMetadata> {
    await transport.requireFeatures(templateTagFeatures(datasetQuery), options);
    const { features } = await transport.server(options);
    return transport.requestParsed(queryMetadataSchema(features), "/api/dataset/query_metadata", {
      ...options,
      method: "POST",
      readOnly: true,
      body: datasetQuery,
    });
  }

  /**
   * Execute a query and download the result data as a file in the specified format. Unlike
   * `query`, this endpoint answers bytes, so a caller consumes the stream rather than a value.
   * `visualization_settings` drive `format_rows` column formatting and, through
   * `pivot_table.column_split`, the layout `pivot_results` lays the rows out in. The server only
   * computes that layout for a query it runs as a pivot, which it reads from the query's own
   * `was-pivot`, so `pivot_results` sets it. A pivot the server would answer with plain rows (a
   * JSON export, or pivoted exports turned off) is refused. `csv_include_bom` opens a CSV with a
   * UTF-8 byte order mark; a server without it drops the key silently, so asking for one is refused
   * there before the wire.
   */
  async function exportQuery(
    format: ExportFormat,
    params: DatasetExportParams,
    options: RequestOptions = {},
  ): Promise<ReadableStream<Uint8Array>> {
    if (params.pivot_results) {
      await assertPivotedExport(transport, format, options);
    }
    if (params.csv_include_bom) {
      await transport.requireFeatures([CSV_BYTE_ORDER_MARK_FEATURE], options);
    }
    const exported = params.pivot_results ? { ...params.query, "was-pivot": true } : params.query;
    return transport.requestStream(`/api/dataset/${format}`, {
      ...options,
      method: "POST",
      readOnly: true,
      body: {
        query: exported,
        visualization_settings: params.visualization_settings,
        format_rows: params.format_rows,
        pivot_results: params.pivot_results,
        csv_include_bom: params.csv_include_bom,
      },
    });
  }

  /**
   * The external form of an MBQL query, as serialization writes it, with references in place of
   * ids. Superusers only.
   */
  async function externalQuery(
    datasetQuery: DatasetQuery,
    options: RequestOptions = {},
  ): Promise<ExternalQuery> {
    const envelope = await transport.requestParsed(ExternalQueryEnvelope, "/api/dataset/external", {
      ...options,
      method: "POST",
      body: { query: datasetQuery },
    });
    return envelope.query;
  }

  /**
   * The instance form of an external MBQL query, with ids in place of references. Superusers only;
   * a reference that does not resolve on the instance is a 400.
   */
  async function instanceQuery(
    external: ExternalQuery,
    options: RequestOptions = {},
  ): Promise<DatasetQuery> {
    const envelope = await transport.requestParsed(InstanceQueryEnvelope, "/api/dataset/instance", {
      ...options,
      method: "POST",
      body: { query: external },
    });
    return envelope.query;
  }

  return {
    query,
    native,
    queryMetadata,
    exportQuery,
    externalQuery: explain("externalQuery", externalQuery),
    instanceQuery: explain("instanceQuery", instanceQuery),
  };
}
