import { z } from "zod";

import { isPlainObject } from "../predicates";
import type { FeatureName } from "../version/features";

// `dataset_query: {}` is accepted by the server's `::query` schema for historic
// reasons but immediately trips the NOT NULL constraint on REPORT_CARD.DATABASE_ID
// during INSERT, surfacing as a raw H2 stack trace. `dataset_query: null` is
// rejected by the create endpoint with a generic 400. Both are unrecoverable —
// reject at the CLI boundary so the agent gets a readable error.
export const DatasetQuery = z
  .object({})
  .loose()
  .refine((value) => "lib/type" in value || "type" in value, {
    message:
      'dataset_query must include "lib/type" (MBQL 5) or "type" (legacy MBQL/native); empty `{}` is rejected',
  })
  .describe("MBQL 5, legacy MBQL, or native query");
export type DatasetQuery = z.infer<typeof DatasetQuery>;

// What a serialized file holds: a database, table or field is named by its path, and a card,
// segment or other entity by its entity id, where a `DatasetQuery` has the instance's numeric ids.
export const ExternalQuery = z
  .object({})
  .loose()
  .describe("MBQL query as serialization writes it, with references in place of ids");
export type ExternalQuery = z.infer<typeof ExternalQuery>;

// The download formats `POST /api/dataset/{format}` and `POST /api/card/{id}/query/{format}`
// stream, and the last path segment of both.
export const ExportFormat = z.enum(["csv", "json", "xlsx"]);
export type ExportFormat = z.infer<typeof ExportFormat>;

// The formats the server can lay out as a pivot; its JSON writer keeps only the ungrouped rows.
export const PivotExportFormat = ExportFormat.exclude(["json"]);

// A server without this feature drops `csv_include_bom` unread and exports without the mark.
export const CSV_BYTE_ORDER_MARK_FEATURE = "exportCsvByteOrderMark" satisfies FeatureName;

// Values stay open: a setting's shape depends on the display, and the server normalizes what it reads.
export const VisualizationSettings = z.record(z.string(), z.unknown());
export type VisualizationSettings = z.infer<typeof VisualizationSettings>;

export const SortDirection = z.enum(["asc", "desc"]);
export type SortDirection = z.infer<typeof SortDirection>;

// An MBQL 5 native stage holds its tags itself, keyed by name or, as a saved card reads back, as a
// list; a legacy native query holds them under `native`. An MBQL 5 stage's own `native` is the SQL
// string, so it never reads as a tag holder.
function templateTagsOf(query: unknown): unknown[] {
  if (!isPlainObject(query)) {
    return [];
  }
  const holders: unknown[] = Array.isArray(query["stages"]) ? query["stages"] : [query["native"]];
  return holders.flatMap((holder) => {
    const tags = isPlainObject(holder) ? holder["template-tags"] : undefined;
    if (Array.isArray(tags)) {
      return tags;
    }
    return isPlainObject(tags) ? Object.values(tags) : [];
  });
}

function bindsColumnOnlyByFieldId(tag: unknown): boolean {
  return isPlainObject(tag) && tag["field-id"] !== undefined && tag["dimension"] === undefined;
}

/**
 * The features a server needs to read `query`'s template tags as sent. A server without
 * `templateTagFieldId` drops a tag's `field-id` unread and keeps a field filter bound to no column;
 * a tag that also names its column by `dimension` reads the same on every server.
 */
export function templateTagFeatures(query: unknown): FeatureName[] {
  return templateTagsOf(query).some(bindsColumnOnlyByFieldId) ? ["templateTagFieldId"] : [];
}
