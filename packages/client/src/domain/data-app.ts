import { z } from "zod";

import { ImplicitActionKind } from "./data-action";
import { DatasetQuery } from "./query";

const DATA_APP_SLUG_MAX_LENGTH = 100;

// Metabase routes these under `/api/ee/apps/`, so an app with one would be unreachable.
const RESERVED_DATA_APP_SLUGS: ReadonlySet<string> = new Set(["repo-status", "generate"]);

export const DataAppSlug = z
  .string()
  .max(DATA_APP_SLUG_MAX_LENGTH, `must be at most ${DATA_APP_SLUG_MAX_LENGTH} characters`)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "must be dash-cased: a-z, 0-9 and single dashes")
  .refine((slug) => !RESERVED_DATA_APP_SLUGS.has(slug), "is reserved by Metabase");

export const DataApp = z
  .object({
    id: z.number().int(),
    slug: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    version: z.number().int(),
    outdated: z.boolean(),
    bundle_path: z.string(),
    enabled: z.boolean(),
    allowed_hosts: z.array(z.string()),
    resource_collection_id: z.number().int(),
    bundle_hash: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .loose();
export type DataApp = z.infer<typeof DataApp>;

// What a non-admin reads: only the fields that navigate to the app. Strict, so an admin answer
// `DataApp` rejects fails here too instead of passing as a summary.
export const DataAppSummary = z
  .object({
    id: z.number().int(),
    slug: z.string(),
    name: z.string(),
    enabled: z.boolean(),
    outdated: z.boolean(),
  })
  .strict();
export type DataAppSummary = z.infer<typeof DataAppSummary>;

export const DataAppEntry = z.union([DataApp, DataAppSummary]);
export type DataAppEntry = z.infer<typeof DataAppEntry>;

// A summary carries no collection, so the admin-only field is optional here.
export const DataAppCompact = DataApp.pick({
  id: true,
  slug: true,
  name: true,
  enabled: true,
  resource_collection_id: true,
  outdated: true,
})
  .strip()
  .partial({ resource_collection_id: true });
export type DataAppCompact = z.infer<typeof DataAppCompact>;

// A data app changes only through a repository import, so an update enables or disables it, and the
// server refuses a body without `enabled`.
export const DataAppUpdateInput = z.object({ enabled: z.boolean() }).strict();
export type DataAppUpdateInput = z.infer<typeof DataAppUpdateInput>;

// A caller writes a generated file at its `path` in the app, so each generation answers its own path.
export const DataAppGeneratedQueriesFile = z
  .object({ path: z.literal("src/metabase.queries.ts"), contents: z.string() })
  .strict();
export type DataAppGeneratedQueriesFile = z.infer<typeof DataAppGeneratedQueriesFile>;

export const DataAppGeneratedActionsFile = z
  .object({ path: z.literal("src/metabase.actions.ts"), contents: z.string() })
  .strict();
export type DataAppGeneratedActionsFile = z.infer<typeof DataAppGeneratedActionsFile>;

export type DataAppGeneratedFile = DataAppGeneratedQueriesFile | DataAppGeneratedActionsFile;

// `name` is the TypeScript export the question or action is written as, so the server refuses one
// that is not a JavaScript identifier, or that another definition of the request has.
export const DataAppQueryDefinition = z
  .object({ name: z.string(), entity_id: z.string(), query: DatasetQuery })
  .strict();
export type DataAppQueryDefinition = z.infer<typeof DataAppQueryDefinition>;

export const DataAppGenerateQueriesInput = z
  .object({ queries: z.array(DataAppQueryDefinition) })
  .strict();
export type DataAppGenerateQueriesInput = z.infer<typeof DataAppGenerateQueriesInput>;

export const DataAppActionDefinition = z
  .object({
    name: z.string(),
    entity_id: z.string(),
    kind: ImplicitActionKind,
    table_id: z.number().int(),
  })
  .strict();
export type DataAppActionDefinition = z.infer<typeof DataAppActionDefinition>;

export const DataAppGenerateActionsInput = z
  .object({ actions: z.array(DataAppActionDefinition) })
  .strict();
export type DataAppGenerateActionsInput = z.infer<typeof DataAppGenerateActionsInput>;
