import { z } from "zod";

import { NonBlankText } from "./text";

export const TipTapNode = z.looseObject({
  type: z.string(),
  text: z.string().optional(),
  attrs: z.record(z.string(), z.unknown()).optional(),
  marks: z.array(z.record(z.string(), z.unknown())).optional(),
  get content() {
    return z.array(TipTapNode).optional();
  },
});
export type TipTapNode = z.infer<typeof TipTapNode>;

// The TipTap editor anchors these node types with an `_id` (each opts in via `createIdAttribute()`
// in the Metabase frontend) and drops it on others; keep this set in sync with that editor.
const NODE_TYPES_WITH_ID = new Set([
  "paragraph",
  "heading",
  "codeBlock",
  "orderedList",
  "bulletList",
  "blockquote",
  "cardEmbed",
  "supportingText",
]);

function validateNodeId({ type, attrs, content = [] }: TipTapNode): boolean {
  const id = attrs?.["_id"];
  if (NODE_TYPES_WITH_ID.has(type) && (typeof id !== "string" || id === "")) {
    return false;
  }
  return content.every(validateNodeId);
}

export const TipTapNodeInput = TipTapNode.refine(validateNodeId, {
  message: `every ${[...NODE_TYPES_WITH_ID].join(", ")} node needs a non-empty string \`_id\``,
});
export type TipTapNodeInput = z.infer<typeof TipTapNodeInput>;

const DocumentCreator = z
  .object({
    id: z.number().int(),
    email: z.string(),
    first_name: z.string().nullable(),
    last_name: z.string().nullable(),
  })
  .loose();

export const Document = z
  .object({
    id: z.number().int(),
    name: z.string(),
    document: TipTapNode.nullable(),
    entity_id: z.string().nullable(),
    collection_id: z.number().int().nullable(),
    collection_position: z.number().int().nullable().optional(),
    creator_id: z.number().int(),
    creator: DocumentCreator.nullable().optional(),
    archived: z.boolean(),
    can_write: z.boolean().optional(),
    can_delete: z.boolean().optional(),
    can_restore: z.boolean().optional(),
    is_remote_synced: z.boolean().optional(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .loose();
export type Document = z.infer<typeof Document>;

export const DocumentCompact = Document.pick({
  id: true,
  name: true,
  collection_id: true,
  archived: true,
  creator_id: true,
  can_write: true,
}).strip();
export type DocumentCompact = z.infer<typeof DocumentCompact>;

// The longest name every server takes for a document it creates or renames.
const DOCUMENT_NAME_MAX_LENGTH = 254;

const DocumentName = z.string().min(1).max(DOCUMENT_NAME_MAX_LENGTH);

const DocumentCardInput = z
  .object({
    name: z.string().min(1),
    dataset_query: z.record(z.string(), z.unknown()),
    display: z.string().min(1),
    visualization_settings: z.record(z.string(), z.unknown()),
    entity_id: z.string().min(1).nullable().optional(),
    parameters: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
    parameter_mappings: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
    description: z.string().min(1).nullable().optional(),
    result_metadata: z.array(z.record(z.string(), z.unknown())).nullable().optional(),
    cache_ttl: z.number().int().positive().nullable().optional(),
  })
  .loose();

const NEW_CARD_KEY_DESCRIPTION =
  "cards to create inline, keyed by the negative placeholder id referenced from cardEmbed nodes";

export const DocumentCreateInput = z
  .object({
    name: DocumentName,
    document: TipTapNodeInput,
    collection_id: z.number().int().positive().nullable().optional(),
    collection_position: z.number().int().positive().nullable().optional(),
    cards: z
      .record(z.string().regex(/^-\d+$/), DocumentCardInput)
      .nullable()
      .optional()
      .describe(NEW_CARD_KEY_DESCRIPTION),
  })
  .loose();
export type DocumentCreateInput = z.infer<typeof DocumentCreateInput>;

export const DocumentUpdateInput = z
  .object({
    name: DocumentName.optional(),
    document: TipTapNodeInput.optional(),
    collection_id: z.number().int().positive().nullable().optional(),
    collection_position: z.number().int().positive().nullable().optional(),
    archived: z.boolean().nullable().optional(),
    cards: z
      .record(z.string().regex(/^-?\d+$/), DocumentCardInput)
      .nullable()
      .optional()
      .describe("cards keyed by card id; negative ids create new cards"),
  })
  .loose();
export type DocumentUpdateInput = z.infer<typeof DocumentUpdateInput>;

// The newest server closes the body map, so the input names exactly the keys it takes. A copy's
// name is refused blank. Metabase 66 refuses one past 254 characters with its own 400, which 59 to
// 65 store.
export const DocumentCopyInput = z
  .object({
    name: NonBlankText.nullable().optional(),
    collection_id: z.number().int().positive().nullable().optional(),
    collection_position: z.number().int().positive().nullable().optional(),
  })
  .strict();
export type DocumentCopyInput = z.infer<typeof DocumentCopyInput>;
