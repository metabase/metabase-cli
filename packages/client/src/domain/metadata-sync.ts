import { z } from "zod";

// A cursor is the sender's alone: a receiver passes it on whatever its JSON shape.
const MetadataSyncCursor = z.json();

// What the receiver asks the sender for. Open, so a newer receiver's keys reach the sender.
export const MetadataSyncRequest = z
  .object({
    database: z.string(),
    engine: z.string(),
    after: MetadataSyncCursor.optional(),
  })
  .loose();
export type MetadataSyncRequest = z.infer<typeof MetadataSyncRequest>;

export const MetadataSyncRequestInput = z
  .object({
    database_id: z.number().int(),
    after: MetadataSyncCursor.optional(),
  })
  .strict();
export type MetadataSyncRequestInput = z.infer<typeof MetadataSyncRequestInput>;

// The sender's page. Open all the way down, since the receiver reads each entry itself and a
// newer sender's keys must reach it unchanged.
export const MetadataSyncAnswer = z
  .object({
    format_version: z.number().int(),
    database: z.string(),
    engine: z.string(),
    batches: z.array(z.object({ type: z.string() }).loose()),
    next: MetadataSyncCursor.optional(),
  })
  .loose();
export type MetadataSyncAnswer = z.infer<typeof MetadataSyncAnswer>;

export const MetadataSyncApplyInput = z
  .object({
    database_id: z.number().int(),
    response: MetadataSyncAnswer,
  })
  .strict();
export type MetadataSyncApplyInput = z.infer<typeof MetadataSyncApplyInput>;

// What an apply did: how many entries it wrote, found already there, or left out.
export const MetadataSyncCounts = z
  .object({
    values_dropped: z.number().int(),
    tables_skipped: z.number().int(),
    left_out: z.number().int(),
    database_updated: z.number().int(),
    tables_inserted: z.number().int(),
    tables_existing: z.number().int(),
    fields_inserted: z.number().int(),
    fks_set: z.number().int(),
    row_counts_set: z.number().int(),
    field_values_inserted: z.number().int(),
  })
  .loose();
export type MetadataSyncCounts = z.infer<typeof MetadataSyncCounts>;

export const MetadataSyncApplied = z
  .object({
    next: MetadataSyncCursor.optional(),
    counts: MetadataSyncCounts,
  })
  .loose();
export type MetadataSyncApplied = z.infer<typeof MetadataSyncApplied>;
