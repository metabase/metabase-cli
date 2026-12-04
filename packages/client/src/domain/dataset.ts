import { z } from "zod";

import type { Features } from "../version/features";
import { Card, ResultColumn } from "./card";
import {
  Database,
  DatabaseCompact,
  DatabaseVirtualTable,
  DatabaseVirtualTableCompact,
} from "./database";
import { Field, FieldBaseType, FieldCompact, FieldSemanticType } from "./field";
import { Snippet, SnippetCompact } from "./snippet";
import { TableQueryMetadata, TableQueryMetadataCompact, tableSchema } from "./table";

export const CompiledQuery = z
  .object({
    // A SQL driver compiles to one string; a document driver's pipeline is a string under `pretty`
    // and a stage list otherwise.
    query: z.union([z.string(), z.array(z.unknown())]),
    params: z.array(z.unknown()).nullable().optional(),
    // A document driver's source collection, absent for a query that reads none. Some patch
    // releases drop the key from every answer, so its absence on a document query says nothing.
    collection: z.string().nullable().optional(),
  })
  .loose();
export type CompiledQuery = z.infer<typeof CompiledQuery>;

export const CompiledQueryCompact = CompiledQuery.pick({
  query: true,
  params: true,
  collection: true,
}).strip();
export type CompiledQueryCompact = z.infer<typeof CompiledQueryCompact>;

const FieldRef = z.tuple([
  z.literal("field"),
  z.string(),
  z.object({ "base-type": FieldBaseType }).loose(),
]);

export const VirtualField = z
  .object({
    // A native card's column has no field of its own, so it is keyed by a field ref.
    id: z.union([z.number().int(), FieldRef]),
    table_id: z.string(),
    name: z.string(),
    display_name: z.string(),
    base_type: FieldBaseType,
    semantic_type: FieldSemanticType.nullable(),
    fk_target_field_id: z.number().int().nullable().optional(),
  })
  .loose();
export type VirtualField = z.infer<typeof VirtualField>;

export const VirtualFieldCompact = VirtualField.pick({
  id: true,
  table_id: true,
  name: true,
  display_name: true,
  base_type: true,
  semantic_type: true,
  fk_target_field_id: true,
}).strip();
export type VirtualFieldCompact = z.infer<typeof VirtualFieldCompact>;

// A card standing in as a source table, id `card__<id>`, with its columns.
export const VirtualTable = DatabaseVirtualTable.extend({ fields: z.array(VirtualField) });
export type VirtualTable = z.infer<typeof VirtualTable>;

export const VirtualTableCompact = DatabaseVirtualTableCompact.extend({
  fields: z.array(VirtualFieldCompact),
});
export type VirtualTableCompact = z.infer<typeof VirtualTableCompact>;

// A query's metadata lists its databases apart, so its tables' own `db` is left unread.
export const QueryMetadataTable = TableQueryMetadata.omit({ db: true });
export type QueryMetadataTable = z.infer<typeof QueryMetadataTable>;

export const QueryMetadataCard = Card.extend({
  result_metadata: z.array(ResultColumn).nullable(),
});
export type QueryMetadataCard = z.infer<typeof QueryMetadataCard>;

const QueryMetadataCardColumnCompact = ResultColumn.pick({
  id: true,
  name: true,
  display_name: true,
  base_type: true,
  semantic_type: true,
}).strip();

export const QueryMetadataCardCompact = QueryMetadataCard.pick({ id: true, name: true, type: true })
  .strip()
  .extend({ result_metadata: z.array(QueryMetadataCardColumnCompact).nullable() });
export type QueryMetadataCardCompact = z.infer<typeof QueryMetadataCardCompact>;

// A server with `queryMetadataSourceCards` lists the cards a query reads from under `cards` and
// the real tables their columns come from under `tables`. Without it, each card stands in `tables`
// as a virtual table, and `cards` is `null`. A model's or native card's own metadata counts the card
// itself among the cards it reads from, as the server walks its card-level columns too.
export const QueryMetadata = z
  .object({
    databases: z.array(Database),
    tables: z.array(z.union([QueryMetadataTable, VirtualTable])),
    cards: z.array(QueryMetadataCard).nullable(),
    // The fields a native query's field filters and its snippets name; a table's own sit under its
    // `fields`.
    fields: z.array(Field),
    snippets: z.array(Snippet),
  })
  .loose();
export type QueryMetadata = z.infer<typeof QueryMetadata>;

const QueryMetadataWireV65 = QueryMetadata.omit({ cards: true });

// A virtual table carries the card's columns but not the card, so it stays a table.
function fromQueryMetadataWireV65(wire: z.infer<typeof QueryMetadataWireV65>): QueryMetadata {
  return { ...wire, cards: null };
}

export function queryMetadataSchema(features: Features): z.ZodType<QueryMetadata> {
  const tables = z.array(z.union([tableSchema(QueryMetadataTable, features), VirtualTable]));
  return features.queryMetadataSourceCards
    ? QueryMetadata.extend({ tables })
    : QueryMetadataWireV65.extend({ tables }).transform(fromQueryMetadataWireV65);
}

// A real table's id is a number and a virtual table's a `card__N` string, which is what tells the
// two members apart.
export const QueryMetadataCompact = z.object({
  databases: z.array(DatabaseCompact),
  tables: z.array(z.union([TableQueryMetadataCompact, VirtualTableCompact])),
  cards: z.array(QueryMetadataCardCompact).nullable(),
  fields: z.array(FieldCompact),
  snippets: z.array(SnippetCompact),
});
export type QueryMetadataCompact = z.infer<typeof QueryMetadataCompact>;
