import { z } from "zod";

import { HttpActionStatus, HttpActionType } from "./http-action";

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

export const DataAppGeneratedFile = z.object({ path: z.string(), contents: z.string() }).strict();
export type DataAppGeneratedFile = z.infer<typeof DataAppGeneratedFile>;

export const DataAppGeneratedFiles = z.array(DataAppGeneratedFile);
export type DataAppGeneratedFiles = z.infer<typeof DataAppGeneratedFiles>;

// A `defineQuery` definition is Metabase's to read: the request carries it as the one stage of a query.
export const DataAppQueryDefinition = z
  .object({
    entityId: z.string(),
    query: z.object({ stages: z.tuple([z.object({}).loose()]) }).strict(),
  })
  .strict();
export type DataAppQueryDefinition = z.infer<typeof DataAppQueryDefinition>;

export const DataAppActionDefinition = z
  .object({
    entityId: z.string(),
    kind: z.enum(["row/create", "row/update", "row/delete"]),
    table: z.object({ id: z.number().int() }).loose(),
  })
  .strict();
export type DataAppActionDefinition = z.infer<typeof DataAppActionDefinition>;

export const DataAppGenerateQueriesInput = z
  .object({ collection: z.string(), queries: z.record(z.string(), DataAppQueryDefinition) })
  .strict();
export type DataAppGenerateQueriesInput = z.infer<typeof DataAppGenerateQueriesInput>;

export const DataAppGenerateActionsInput = z
  .object({ collection: z.string(), actions: z.record(z.string(), DataAppActionDefinition) })
  .strict();
export type DataAppGenerateActionsInput = z.infer<typeof DataAppGenerateActionsInput>;

/**
 * An HTTP action as an app's `defineHttpAction` exports it. Metabase checks the rest, so only
 * what tells an action apart is read.
 */
export const DataAppHttpActionDefinition = z
  .object({ type: HttpActionType, entity_id: z.string() })
  .loose();
export type DataAppHttpActionDefinition = z.infer<typeof DataAppHttpActionDefinition>;

export const DataAppGenerateHttpActionsInput = z
  .object({ collection: z.string(), actions: z.record(z.string(), DataAppHttpActionDefinition) })
  .strict();
export type DataAppGenerateHttpActionsInput = z.infer<typeof DataAppGenerateHttpActionsInput>;

// Metabase names the file in the collection's directory, so a name with a path separator isn't
// one a caller should write.
const HTTP_ACTION_FILE_NAME = /^[^/\\]+\.yaml$/;

/**
 * An HTTP action file as Metabase writes it: its name in the app collection's directory and its
 * text, and whether the action could run on the instance once imported.
 */
export const DataAppGeneratedHttpActionFile = z
  .object({
    path: z.string().regex(HTTP_ACTION_FILE_NAME),
    contents: z.string(),
    status: HttpActionStatus,
  })
  .strict();
export type DataAppGeneratedHttpActionFile = z.infer<typeof DataAppGeneratedHttpActionFile>;

export const DataAppGeneratedHttpActionFiles = z.array(DataAppGeneratedHttpActionFile);
export type DataAppGeneratedHttpActionFiles = z.infer<typeof DataAppGeneratedHttpActionFiles>;
