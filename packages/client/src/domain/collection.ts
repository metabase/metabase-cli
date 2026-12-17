import { z } from "zod";

import { NonBlankText } from "./text";

export const CollectionId = z.union([z.number().int(), z.string()]);
export type CollectionId = z.infer<typeof CollectionId>;

export const CollectionAuthorityLevel = z.enum(["official"]);
export type CollectionAuthorityLevel = z.infer<typeof CollectionAuthorityLevel>;

export const CollectionType = z.enum([
  "instance-analytics",
  "trash",
  "library",
  "library-data",
  "library-metrics",
  "library-dashboards",
  "tenant-specific-root-collection",
]);
export type CollectionType = z.infer<typeof CollectionType>;

export const CollectionNamespace = z.enum([
  "transforms",
  "snippets",
  "analytics",
  "shared-tenant-collection",
  "tenant-specific",
  "data-apps",
  "data-actions",
]);
export type CollectionNamespace = z.infer<typeof CollectionNamespace>;

export const CollectionListFilter = z.enum(["all", "archived", "personal"]);
export type CollectionListFilter = z.infer<typeof CollectionListFilter>;

export const COLLECTION_ITEM_FILTER_MODELS = [
  "card",
  "dataset",
  "metric",
  "dashboard",
  "snippet",
  "collection",
  "document",
  "exploration",
  "table",
  "transform",
  "measure",
  "pulse",
  "timeline",
  "action",
  "no_models",
] as const;
export const CollectionItemFilterModel = z.enum(COLLECTION_ITEM_FILTER_MODELS);
export type CollectionItemFilterModel = z.infer<typeof CollectionItemFilterModel>;

// `indexed-entity` is a valid response model but not accepted as a filter value.
export const COLLECTION_ITEM_MODELS = [...COLLECTION_ITEM_FILTER_MODELS, "indexed-entity"] as const;
export const CollectionItemModel = z.enum(COLLECTION_ITEM_MODELS);
export type CollectionItemModel = z.infer<typeof CollectionItemModel>;

export const COLLECTION_PINNED_STATES = ["all", "is_pinned", "is_not_pinned"] as const;
export const CollectionPinnedState = z.enum(COLLECTION_PINNED_STATES);
export type CollectionPinnedState = z.infer<typeof CollectionPinnedState>;

export const Collection = z
  .object({
    id: CollectionId,
    name: z.string(),
    description: z.string().nullable().optional(),
    archived: z.boolean().optional(),
    location: z.string().nullable().optional(),
    parent_id: CollectionId.nullable().optional(),
    personal_owner_id: z.number().int().nullable().optional(),
    is_personal: z.boolean().optional(),
    authority_level: CollectionAuthorityLevel.nullable().optional(),
    type: CollectionType.nullable().optional(),
    namespace: CollectionNamespace.nullable().optional(),
    entity_id: z.string().nullable().optional(),
    slug: z.string().optional(),
    can_write: z.boolean().optional(),
    // Nullable in the DB (v58 migration adds it with `nullable: true`); the list/get endpoints
    // hydrate it to a boolean, but raw-row responses (e.g. publish's target_collection) can
    // carry the column verbatim.
    is_remote_synced: z.boolean().nullable().optional(),
  })
  .loose();
export type Collection = z.infer<typeof Collection>;

export const CollectionAncestor = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  type: z.string().nullable(),
  personal_owner_id: z.number().int().positive().nullable(),
});
export type CollectionAncestor = z.infer<typeof CollectionAncestor>;

// The server names its namespace's root collection by the id `"root"`, as no collection the
// database holds.
const RootCollectionAncestor = z.object({ id: z.literal("root"), name: z.string() });

// A single collection read. `effective_ancestors` are the ancestors the caller can read, root-most
// first: the root leads unless the collection is the root itself or the caller cannot read the root,
// and an ancestor the caller cannot read is left out.
export const CollectionDetail = Collection.extend({
  effective_ancestors: z.array(z.union([RootCollectionAncestor, CollectionAncestor])),
});
export type CollectionDetail = z.infer<typeof CollectionDetail>;

export const CollectionCompact = Collection.pick({
  id: true,
  name: true,
  description: true,
  archived: true,
  location: true,
  parent_id: true,
  type: true,
  namespace: true,
  authority_level: true,
  is_personal: true,
  is_remote_synced: true,
}).strip();
export type CollectionCompact = z.infer<typeof CollectionCompact>;

// A collection as a caller walking every collection reads it to find its own: no field a closed enum
// pins, so a `type`, `namespace` or `authority_level` this client does not know costs one
// collection nothing and the list nothing.
export const CollectionSummary = Collection.pick({
  id: true,
  name: true,
  location: true,
  personal_owner_id: true,
  archived: true,
  is_remote_synced: true,
  entity_id: true,
}).strip();
export type CollectionSummary = z.infer<typeof CollectionSummary>;

// `archived` and `display` arrive as null on the wire for some model types (snippet,
// pulse, timeline, transform, document, table) — those queries don't select the column,
// so the union-all pads it with null. Stay permissive.
export const CollectionItem = z
  .object({
    id: z.number().int(),
    model: CollectionItemModel,
    name: z.string(),
    description: z.string().nullable().optional(),
    archived: z.boolean().nullable(),
    collection_id: CollectionId.nullable().optional(),
    collection_position: z.number().int().nullable().optional(),
    display: z.string().nullable().optional(),
    location: z.string().nullable().optional(),
    entity_id: z.string().nullable().optional(),
    database_id: z.number().int().nullable().optional(),
    dashboard_id: z.number().int().nullable().optional(),
  })
  .loose();
export type CollectionItem = z.infer<typeof CollectionItem>;

export const CollectionItemCompact = CollectionItem.pick({
  id: true,
  model: true,
  name: true,
  description: true,
  archived: true,
  collection_id: true,
}).strip();
export type CollectionItemCompact = z.infer<typeof CollectionItemCompact>;

const CollectionTreeNodeBase = z
  .object({
    id: CollectionId,
    name: z.string(),
    description: z.string().nullable().optional(),
    archived: z.boolean().optional(),
    location: z.string().nullable().optional(),
    type: CollectionType.nullable().optional(),
    authority_level: CollectionAuthorityLevel.nullable().optional(),
    here: z.array(CollectionItemModel).optional(),
    below: z.array(CollectionItemModel).optional(),
  })
  .loose();

export type CollectionTreeNode = z.infer<typeof CollectionTreeNodeBase> & {
  children: CollectionTreeNode[];
};

export const CollectionTreeNode: z.ZodType<CollectionTreeNode> = CollectionTreeNodeBase.extend({
  children: z.lazy(() => z.array(CollectionTreeNode)),
});

export const CollectionCreateInput = z
  .object({
    name: z.string().min(1),
    description: z.string().min(1).nullable().optional(),
    parent_id: z.number().int().positive().nullable().optional(),
    namespace: CollectionNamespace.nullable().optional(),
    authority_level: CollectionAuthorityLevel.nullable().optional(),
  })
  .loose();
export type CollectionCreateInput = z.infer<typeof CollectionCreateInput>;

// The server drops a key it does not declare, and one with `collectionUpdateAbsentArchivedRestores`
// reads an absent `archived` as false, so a misspelt key would leave an empty patch that still
// restores an archived collection. The input therefore names exactly the keys the server takes and
// refuses a patch that carries none.
const CollectionUpdateFields = z
  .object({
    name: NonBlankText.optional(),
    description: NonBlankText.nullable().optional(),
    parent_id: z.number().int().positive().nullable().optional(),
    authority_level: CollectionAuthorityLevel.nullable().optional(),
    archived: z.boolean().optional(),
  })
  .strict();

export const CollectionUpdateInput = CollectionUpdateFields.refine(
  (patch) => Object.keys(patch).length > 0,
  `the patch is empty: give at least one of ${Object.keys(CollectionUpdateFields.shape).join(", ")}`,
);
export type CollectionUpdateInput = z.infer<typeof CollectionUpdateInput>;
