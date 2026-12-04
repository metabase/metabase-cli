import { z } from "zod";

import type { Features } from "../version/features";
import { gateInput } from "../version/input-gate-registry";
import type { FeatureName } from "../version/features";
import type { InputGate } from "../version/input-gates";

import { Field, FieldCompact, FieldWithTarget } from "./field";

const TableEntityType = z.enum([
  "entity/GenericTable",
  "entity/UserTable",
  "entity/CompanyTable",
  "entity/TransactionTable",
  "entity/ProductTable",
  "entity/SubscriptionTable",
  "entity/EventTable",
]);

export const TableVisibilityType = z.enum(["hidden", "technical", "cruft"]);
export type TableVisibilityType = z.infer<typeof TableVisibilityType>;

const TableFieldOrder = z.enum(["alphabetical", "custom", "database", "smart"]);

const TableDataAuthority = z.enum(["unconfigured", "authoritative", "computed", "ingested"]);

// Metabase 58 names a table's layer after a medallion metal; 59 replaced the vocabulary with one
// value fewer, so neither set maps onto the other and the canonical value is whichever the server
// speaks.
export const TableDataLayerTier = z.enum(["final", "internal", "hidden"]);
export type TableDataLayerTier = z.infer<typeof TableDataLayerTier>;

export const TableDataLayerMedallion = z.enum(["gold", "silver", "bronze", "copper"]);
export type TableDataLayerMedallion = z.infer<typeof TableDataLayerMedallion>;

export const TableDataLayer = z.enum([
  ...TableDataLayerTier.options,
  ...TableDataLayerMedallion.options,
]);
export type TableDataLayer = z.infer<typeof TableDataLayer>;

export const Table = z
  .object({
    id: z.number().int(),
    name: z.string(),
    display_name: z.string(),
    description: z.string().nullable(),
    // What an admin warns a reader about the table's data.
    caveats: z.string().nullable(),
    db_id: z.number().int(),
    schema: z.string().nullable(),
    entity_type: TableEntityType.nullable(),
    // Whether the table is hidden, and where a visible one sits. `null` only on Metabase 58, after a
    // write cleared it.
    data_layer: TableDataLayer.nullable(),
    // The database's own estimate as its last sync read it, `null` where the engine keeps none or
    // had none yet.
    estimated_row_count: z.number().int().nullable(),
    active: z.boolean(),
    fields: z.array(Field).optional(),
  })
  .loose();
export type Table = z.infer<typeof Table>;

// Metabase before 66 also sends `is_published` and `collection_id` on every table, and from 59
// `transform_id`. 66 keeps none of them: it sends a published table's `collection` instead, on the
// endpoints that hydrate one, and the table listing hydrates a transform target's `transform` where
// transforms are enabled. So the three are dropped wherever a server sends them and
// a table reads as the newest server answers it. `collection` and `transform` are left as each
// server sends them.
export function withoutPublicationAndTransformKeys<T extends Table>(table: T): T {
  const answered = { ...table };
  delete answered["is_published"];
  delete answered["collection_id"];
  delete answered["transform_id"];
  return answered;
}

// Metabase before 66 says a table is hidden through `visibility_type` (`hidden`, `technical` or
// `cruft`) and keeps `data_layer` in step only when an update writes one of the two, so a table sync
// hid on creation carries a visible layer. 66 drops `visibility_type` and its upgrade makes
// `data_layer` agree with it, so the layer is read here as that upgrade writes it and a table reads
// the same before and after it: the three kinds of hidden become the one hidden layer. That merges
// three wire states into one on purpose, since it is the state the upgrade leaves the table in.
const TableVisibilityWireV58 = z.object({ visibility_type: TableVisibilityType.nullable() });

// A visible table whose layer says hidden, or says nothing, is `internal` after the upgrade.
function tierLayer(
  visibility: TableVisibilityType | null,
  layer: TableDataLayer | null,
): TableDataLayer {
  if (visibility !== null) {
    return "hidden";
  }
  return layer === null || layer === "hidden" ? "internal" : layer;
}

// Metabase 58 hides a table in the `copper` layer and has no layer a visible table falls back to.
function medallionLayer(
  visibility: TableVisibilityType | null,
  layer: TableDataLayer | null,
): TableDataLayer | null {
  return visibility === null ? layer : "copper";
}

/**
 * Reads `table`, a schema of a table, as Metabase 66 answers it from a server with `features`:
 * `data_layer` alone says whether the table is hidden, and the table carries no `visibility_type`,
 * `is_published` or `collection_id`.
 */
export function tableSchema<T extends Table>(
  table: z.ZodType<T>,
  features: Features,
): z.ZodType<T> {
  if (!features.tableVisibilityType) {
    return table.transform(withoutPublicationAndTransformKeys);
  }
  const readLayer = features.tableDataLayerTiers ? tierLayer : medallionLayer;
  return z.intersection(TableVisibilityWireV58, table).transform((wire) => {
    const answered: T = { ...wire, data_layer: readLayer(wire.visibility_type, wire.data_layer) };
    delete answered["visibility_type"];
    return withoutPublicationAndTransformKeys(answered);
  });
}

// The database a single table's metadata read carries. Named apart from `Database` because a
// database lists its tables, so the two modules cannot import each other.
export const TableDatabase = z
  .object({
    id: z.number().int(),
    name: z.string(),
    engine: z.string(),
    // What the database's driver can run, such as `nested-queries` or `left-join`; left out when
    // the driver is not loaded.
    features: z.array(z.string()).optional(),
  })
  .loose();
export type TableDatabase = z.infer<typeof TableDatabase>;

export const TableQueryMetadata = Table.extend({
  fields: z.array(FieldWithTarget),
  db: TableDatabase,
});
export type TableQueryMetadata = z.infer<typeof TableQueryMetadata>;

export const TableGetInclude = z.enum(["fields"]);
export type TableGetInclude = z.infer<typeof TableGetInclude>;

export const TableCompact = Table.pick({
  id: true,
  name: true,
  display_name: true,
  description: true,
  db_id: true,
  schema: true,
  entity_type: true,
  data_layer: true,
  active: true,
})
  .strip()
  .extend({
    fields: z.array(FieldCompact).optional(),
  });
export type TableCompact = z.infer<typeof TableCompact>;

export const TableQueryMetadataCompact = TableCompact.extend({ fields: z.array(FieldCompact) });
export type TableQueryMetadataCompact = z.infer<typeof TableQueryMetadataCompact>;

// The list filters an older server drops without a word, each with the feature it needs. Every
// server applies such a filter only when it is `true`, so a `false` one needs no feature.
export const TableListFilter = z.enum([
  "can-query",
  "can-write",
  "include-transform-targets",
  "unused-only",
  "published-only",
]);
export type TableListFilter = z.infer<typeof TableListFilter>;

export const TABLE_LIST_FILTER_FEATURES: Readonly<Record<TableListFilter, FeatureName>> = {
  "can-query": "tableListAccessFilters",
  "can-write": "tableListAccessFilters",
  "include-transform-targets": "tableListTransformTargets",
  "unused-only": "tableUnusedFilter",
  "published-only": "tableListPublishedFilter",
};

export const DATA_LAYER_TIER_GATE: InputGate = {
  feature: "tableDataLayerTiers",
  effect: "needs",
  when: { kind: "values", values: TableDataLayerTier.options },
};

export const DATA_LAYER_MEDALLION_GATE: InputGate = {
  feature: "tableDataLayerTiers",
  effect: "supersededBy",
  when: { kind: "values", values: TableDataLayerMedallion.options },
};

// A server without the feature keeps every table in a layer and answers a `null` with a 400.
export const DATA_LAYER_WITHDRAWAL_GATE: InputGate = {
  feature: "tableDataLayerWithdrawal",
  effect: "needs",
  when: { kind: "values", values: [null] },
};

// A measure or segment create: a server holding the feature reads the table off the definition and
// its closed body drops `table_id`; one without it requires the key, so every server is sent it.
export const TABLE_FROM_DEFINITION_GATE: InputGate = {
  feature: "tableFromDefinition",
  effect: "droppedBy",
  when: { kind: "present" },
};

// A server without the feature drops `visibility_type` from an update unread and answers as if it
// had hidden or shown the table.
export const VISIBILITY_TYPE_GATE: InputGate = {
  feature: "tableVisibilityType",
  effect: "needs",
  when: { kind: "present" },
};

// No `null`: a server that writes it into the table's NOT NULL column fails with a bare 500, and
// the rest answer it with a 400.
const TableDataAuthorityInput = TableDataAuthority.optional();

export const TableDataSource = z.enum([
  "unknown",
  "ingested",
  "metabase-transform",
  "transform",
  "source-data",
  "upload",
]);
export type TableDataSource = z.infer<typeof TableDataSource>;

// The update writes `display_name`, `entity_type`, `show_in_getting_started`, `field_order` and
// `collection_id` only when non-null and drops a `null` without a word, so those take no `null`.
export const TableUpdateInput = z
  .object({
    display_name: z.string().min(1).optional(),
    entity_type: TableEntityType.optional(),
    visibility_type: gateInput(TableVisibilityType.nullable().optional(), VISIBILITY_TYPE_GATE),
    description: z.string().nullable().optional(),
    caveats: z.string().nullable().optional(),
    points_of_interest: z.string().nullable().optional(),
    show_in_getting_started: z.boolean().optional(),
    field_order: TableFieldOrder.optional(),
    data_authority: TableDataAuthorityInput,
    data_source: TableDataSource.nullable().optional(),
    data_layer: gateInput(
      TableDataLayer.nullable().optional(),
      DATA_LAYER_TIER_GATE,
      DATA_LAYER_MEDALLION_GATE,
      DATA_LAYER_WITHDRAWAL_GATE,
    ),
    owner_email: z.string().nullable().optional(),
    owner_user_id: z.number().int().nullable().optional(),
    collection_id: z.number().int().positive().optional(),
  })
  .loose();
export type TableUpdateInput = z.infer<typeof TableUpdateInput>;

// The server splits a schema id on every `:`, reads the first part with `parse-long` as a database
// id and the second as the schema name, an absent name matching the tables that have no schema. So
// `"1:"` picks database 1's schema-less tables, a first part that is not a number selects nothing,
// and a schema name holding a `:` is cut short and selects another schema. The database id must be
// written plainly, without the sign or leading zeros `parse-long` would also read, in at most 18
// digits, which always fit a `long`.
export const TableSchemaId = z.string().regex(/^[1-9]\d{0,17}:[^:]*$/, {
  error: 'expected a schema id "<db-id>:<schema>" with a positive database id',
});

// A set of tables named by any mix of database ids, `"<db_id>:<schema>"` ids and table ids; the
// selectors are unioned. Strict because a server that drops an unknown key reads what is left as
// a selection of nothing and answers as if it had acted.
export const TableSelectors = z
  .object({
    database_ids: z.array(z.number().int().positive()).optional(),
    schema_ids: z.array(TableSchemaId).optional(),
    table_ids: z.array(z.number().int().positive()).optional(),
  })
  .strict();
export type TableSelectors = z.infer<typeof TableSelectors>;

export const TableBulkEditFields = z.object({
  data_authority: TableDataAuthorityInput,
  data_source: TableDataSource.nullable().optional(),
  data_layer: gateInput(TableDataLayerTier.nullable().optional(), DATA_LAYER_WITHDRAWAL_GATE),
  entity_type: TableEntityType.nullable().optional(),
  owner_email: z.string().nullable().optional(),
  owner_user_id: z.number().int().positive().nullable().optional(),
});

// Strict because the server drops a key it does not know and answers as if it had applied the
// rest, so a stray key is refused here rather than silently ignored.
export const TableBulkEditInput = TableSelectors.extend(TableBulkEditFields.shape).strict();
export type TableBulkEditInput = z.infer<typeof TableBulkEditInput>;

// The single-table sync endpoints acknowledge with a fixed status, restated with the table id.
export const TableSchemaSyncResult = z.object({
  id: z.number().int(),
  status: z.literal("ok"),
});
export type TableSchemaSyncResult = z.infer<typeof TableSchemaSyncResult>;

export const TableFieldValuesResult = z.object({
  id: z.number().int(),
  status: z.literal("success"),
});
export type TableFieldValuesResult = z.infer<typeof TableFieldValuesResult>;

// The selector endpoints answer the same whether or not the selectors matched a table, so the
// confirmation is the accepted request restated; it cannot say which tables were touched.
export const TableSelectionResult = TableSelectors.extend({ accepted: z.literal(true) }).strict();
export type TableSelectionResult = z.infer<typeof TableSelectionResult>;

export const TableBulkEditResult = TableBulkEditInput.extend({
  accepted: z.literal(true),
}).strict();
export type TableBulkEditResult = z.infer<typeof TableBulkEditResult>;

// A field whose `fk_target_field_id` points into this table, the table's own fields included. Both
// ends arrive with their `table` hydrated.
const TableForeignKeyEnd = Field.extend({ table: Table });

export const TableForeignKey = z
  .object({
    relationship: z.literal("Mt1"),
    origin_id: z.number().int(),
    origin: TableForeignKeyEnd,
    destination_id: z.number().int(),
    destination: TableForeignKeyEnd,
  })
  .loose();
export type TableForeignKey = z.infer<typeof TableForeignKey>;

export function tableForeignKeySchema(features: Features): z.ZodType<TableForeignKey> {
  const end = TableForeignKeyEnd.extend({ table: tableSchema(Table, features) });
  return TableForeignKey.extend({ origin: end, destination: end });
}

// The destination table is the one asked about, so only the origin keeps its table.
const TableForeignKeyOriginCompact = FieldCompact.extend({
  table: Table.pick({
    id: true,
    name: true,
    display_name: true,
    schema: true,
    db_id: true,
  }).strip(),
});

export const TableForeignKeyCompact = TableForeignKey.pick({
  relationship: true,
  origin_id: true,
  destination_id: true,
})
  .strip()
  .extend({
    origin: TableForeignKeyOriginCompact,
    destination: FieldCompact,
  });
export type TableForeignKeyCompact = z.infer<typeof TableForeignKeyCompact>;
