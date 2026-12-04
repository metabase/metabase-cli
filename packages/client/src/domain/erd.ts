import { z } from "zod";

import type { Features } from "../version/features";

import { FieldBaseType, FieldSemanticType } from "./field";
import { TableDataLayerTier, TableVisibilityType } from "./table";

// `fk_target_field_id` and `fk_target_table_id` are `null` when the field is no foreign key or when
// its target table is one the caller may not read; a readable target outside the drawn nodes still
// carries both, so a caller can widen the diagram towards it.
export const ErdField = z
  .object({
    id: z.number().int(),
    name: z.string(),
    display_name: z.string(),
    database_type: z.string(),
    base_type: FieldBaseType.nullable(),
    effective_type: FieldBaseType.nullable(),
    semantic_type: FieldSemanticType.nullable(),
    fk_target_field_id: z.number().int().nullable(),
    fk_target_table_id: z.number().int().nullable(),
  })
  .loose();
export type ErdField = z.infer<typeof ErdField>;

// A user when `owner_user_id` names one, else the bare `owner_email`, else `null`.
const ErdOwner = z
  .object({
    id: z.number().int().optional(),
    email: z.string(),
    first_name: z.string().nullable().optional(),
    last_name: z.string().nullable().optional(),
  })
  .loose()
  .nullable();

export const ErdNode = z
  .object({
    table_id: z.number().int(),
    name: z.string(),
    display_name: z.string(),
    description: z.string().nullable(),
    owner: ErdOwner,
    schema: z.string().nullable(),
    // `null` on a server that says only whether a table is hidden, and so cannot tell a visible
    // table's layer.
    data_layer: TableDataLayerTier.nullable(),
    db_id: z.number().int(),
    fields: z.array(ErdField),
  })
  .loose();
export type ErdNode = z.infer<typeof ErdNode>;

// A server with `tableVisibilityType` draws a node with the table's `visibility_type`, any value of
// which hides it, and without its layer.
const ErdNodeWireV62 = ErdNode.omit({ data_layer: true }).extend({
  visibility_type: TableVisibilityType.nullable(),
});
type ErdNodeWireV62 = z.infer<typeof ErdNodeWireV62>;

function erdNodeFromV62({ visibility_type, ...node }: ErdNodeWireV62): ErdNode {
  return { ...node, data_layer: visibility_type === null ? null : "hidden" };
}

// `one-to-one` when both ends are primary keys in the warehouse, else `many-to-one` from the source.
export const ErdEdge = z
  .object({
    source_table_id: z.number().int(),
    source_field_id: z.number().int(),
    target_table_id: z.number().int(),
    target_field_id: z.number().int(),
    relationship: z.enum(["one-to-one", "many-to-one"]),
  })
  .loose();
export type ErdEdge = z.infer<typeof ErdEdge>;

export const Erd = z
  .object({
    nodes: z.array(ErdNode),
    edges: z.array(ErdEdge),
  })
  .loose();
export type Erd = z.infer<typeof Erd>;

export function erdSchema(features: Features): z.ZodType<Erd> {
  if (!features.tableVisibilityType) {
    return Erd;
  }
  return Erd.extend({ nodes: z.array(ErdNodeWireV62.transform(erdNodeFromV62)) });
}
