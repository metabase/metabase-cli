import { z } from "zod";

export const TransformIndexColumn = z
  .object({
    name: z.string().min(1).max(255),
    direction: z.enum(["asc", "desc"]).optional(),
  })
  .loose();
export type TransformIndexColumn = z.infer<typeof TransformIndexColumn>;

// 63 is the Postgres identifier limit, the tightest engine the server supports.
const TransformIndexName = z.string().min(1).max(63);

const TransformIndexColumns = z.array(TransformIndexColumn).min(1);

// Postgres, MySQL and SQL Server secondary indexes share one shape.
const ClassicalIndexDefinition = z
  .object({
    kind: z.enum([
      "btree",
      "hash",
      "gin",
      "gist",
      "brin",
      "spgist",
      "fulltext",
      "spatial",
      "clustered",
      "nonclustered",
      "columnstore",
    ]),
    name: TransformIndexName,
    columns: TransformIndexColumns,
    include: z.array(z.string().min(1).max(255)).optional(),
    unique: z.boolean().optional(),
  })
  .loose();

// Redshift sort key, declared inline with the table.
const SortkeyDefinition = z
  .object({
    kind: z.literal("sortkey"),
    style: z.enum(["compound", "interleaved"]),
    columns: TransformIndexColumns,
  })
  .loose();

// Redshift distribution: only a `key` style names a column, exactly one.
const DistkeyDefinition = z
  .object({
    kind: z.literal("distkey"),
    style: z.enum(["key", "all", "even"]),
    columns: TransformIndexColumns.max(1).optional(),
  })
  .loose();

// Snowflake clustering is standalone and needs `name`; BigQuery's is inline and takes none.
const ClusteringDefinition = z
  .object({
    kind: z.literal("clustering"),
    name: TransformIndexName.optional(),
    columns: TransformIndexColumns,
  })
  .loose();

// ClickHouse ORDER BY, declared inline with the table.
const OrderByDefinition = z
  .object({
    kind: z.literal("order-by"),
    columns: TransformIndexColumns,
  })
  .loose();

// ClickHouse data-skipping index.
const SkipIndexDefinition = z
  .object({
    kind: z.literal("skip-index"),
    name: TransformIndexName,
    columns: TransformIndexColumns,
    type: z.enum(["minmax", "bloom_filter"]),
    granularity: z.number().int().positive().optional(),
  })
  .loose();

export const TransformIndexDefinition = z.discriminatedUnion("kind", [
  ClassicalIndexDefinition,
  SortkeyDefinition,
  DistkeyDefinition,
  ClusteringDefinition,
  OrderByDefinition,
  SkipIndexDefinition,
]);
export type TransformIndexDefinition = z.infer<typeof TransformIndexDefinition>;

export const TransformIndexRequestStatus = z.enum([
  "create-pending",
  "update-pending",
  "delete-pending",
  "running",
  "succeeded",
  "failed",
]);
export type TransformIndexRequestStatus = z.infer<typeof TransformIndexRequestStatus>;

export const TransformIndexRequest = z
  .object({
    id: z.number().int(),
    transform_id: z.number().int(),
    index_name: z.string(),
    structured: TransformIndexDefinition,
    status: TransformIndexRequestStatus,
    error_message: z.string().nullable(),
    last_executed_at: z.string().nullable(),
  })
  .loose();
export type TransformIndexRequest = z.infer<typeof TransformIndexRequest>;

export const TransformIndexRequestCompact = TransformIndexRequest.pick({
  id: true,
  transform_id: true,
  index_name: true,
  status: true,
  error_message: true,
}).strip();
export type TransformIndexRequestCompact = z.infer<typeof TransformIndexRequestCompact>;

/**
 * An index on a transform's output table, as the warehouse reports it, merged with the request
 * Metabase holds for it when it manages it. `kind` is the warehouse's own access method for an
 * index Metabase does not manage, so it is not limited to the kinds a request may ask for.
 */
export const TransformIndex = z
  .object({
    name: z.string().nullable(),
    kind: z.string(),
    key_columns: z.array(z.string()),
    include_columns: z.array(z.string().nullable()),
    is_unique: z.boolean(),
    is_primary: z.boolean(),
    is_valid: z.boolean(),
    partial_predicate: z.string().nullable(),
    access_method: z.string().nullable(),
    metabase_managed: z.boolean(),
    present_in_warehouse: z.boolean(),
    request: TransformIndexRequest.optional(),
  })
  .loose();
export type TransformIndex = z.infer<typeof TransformIndex>;

export const TransformIndexCompact = TransformIndex.pick({
  name: true,
  kind: true,
  key_columns: true,
  is_unique: true,
  is_primary: true,
  metabase_managed: true,
  present_in_warehouse: true,
})
  .strip()
  .extend({ request: TransformIndexRequestCompact.optional() });
export type TransformIndexCompact = z.infer<typeof TransformIndexCompact>;
