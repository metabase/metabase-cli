import { z } from "zod";

// What the receiver asks the sender for. `known` describes the metadata the receiver has, as hashes
// and the names of some Tables, in a form only the two servers read. Open, so a newer receiver's
// keys reach the sender.
export const MetadataSyncRequest = z
  .object({
    database: z.string(),
    engine: z.string(),
    receiver_database_id: z.number().int(),
    format_versions: z.array(z.number().int()),
    known: z.json().optional(),
  })
  .loose();
export type MetadataSyncRequest = z.infer<typeof MetadataSyncRequest>;

export const MetadataSyncRequestInput = z
  .object({
    database_id: z.number().int(),
  })
  .strict();
export type MetadataSyncRequestInput = z.infer<typeof MetadataSyncRequestInput>;

// What the sender's answer holds: the next part of what it has and the receiver lacks or has
// differently. Open all the way down, since the receiver reads each entry itself.
export const MetadataSyncAnswerBody = z
  .object({
    format_version: z.number().int(),
    database: z.string(),
    engine: z.string(),
    receiver_database_id: z.number().int(),
    batches: z.array(z.object({ type: z.string() }).loose()),
    more: z.boolean(),
  })
  .loose();
export type MetadataSyncAnswerBody = z.infer<typeof MetadataSyncAnswerBody>;

// The sender's answer as the JSON text it arrived in. It holds field values, and parsing would round
// an integer above 2^53.
export const MetadataSyncAnswer = z
  .object({
    text: z.string(),
  })
  .strict();
export type MetadataSyncAnswer = z.infer<typeof MetadataSyncAnswer>;

export const MetadataSyncApplyInput = z
  .object({
    database_id: z.number().int(),
    response: MetadataSyncAnswer,
  })
  .strict();
export type MetadataSyncApplyInput = z.infer<typeof MetadataSyncApplyInput>;

// What an apply did: how many entries it wrote, retired, found unchanged, or left out.
export const MetadataSyncCounts = z
  .object({
    values_dropped: z.number().int(),
    tables_skipped: z.number().int(),
    left_out: z.number().int(),
    database_updated: z.number().int(),
    tables_inserted: z.number().int(),
    tables_updated: z.number().int(),
    tables_unchanged: z.number().int(),
    tables_retired: z.number().int(),
    fields_inserted: z.number().int(),
    fields_updated: z.number().int(),
    fields_retired: z.number().int(),
    link_tables_updated: z.number().int(),
    link_tables_cleared: z.number().int(),
    fks_changed: z.number().int(),
    stats_tables_updated: z.number().int(),
    stats_tables_cleared: z.number().int(),
    field_values_inserted: z.number().int(),
    field_values_updated: z.number().int(),
  })
  .loose();
export type MetadataSyncCounts = z.infer<typeof MetadataSyncCounts>;

// `progress` says whether this apply changed what the next request is built from. `more` without it
// means the next answer would be the same one, unless this answer had been applied before.
export const MetadataSyncApplied = z
  .object({
    more: z.boolean(),
    progress: z.boolean(),
    counts: MetadataSyncCounts,
  })
  .loose();
export type MetadataSyncApplied = z.infer<typeof MetadataSyncApplied>;
