import { z } from "zod";

import type { FeatureName } from "../version/features";
import { gateInput } from "../version/input-gate-registry";
import type { InputGate } from "../version/input-gates";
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

// The file a generation from YAML files answers, with the `path` in the app a caller writes it at.
export const DataAppGeneratedQueriesFile = z
  .object({ path: z.literal("src/metabase.queries.ts"), contents: z.string() })
  .strict();
export type DataAppGeneratedQueriesFile = z.infer<typeof DataAppGeneratedQueriesFile>;

export const DataAppGeneratedActionsFile = z
  .object({ path: z.literal("src/metabase.actions.ts"), contents: z.string() })
  .strict();
export type DataAppGeneratedActionsFile = z.infer<typeof DataAppGeneratedActionsFile>;

export type DataAppGeneratedFile = DataAppGeneratedQueriesFile | DataAppGeneratedActionsFile;

// What a server that generates from an app's TypeScript answers: its `src/metabase.schema.ts`, or
// the YAML files of its questions or actions, by file name in its collection's directory.
export const DataAppGeneratedFiles = z.array(
  z.object({ path: z.string(), contents: z.string() }).strict(),
);
export type DataAppGeneratedFiles = z.infer<typeof DataAppGeneratedFiles>;

// `name` is the TypeScript export the question or action is written as, so the server refuses one
// that is not a JavaScript identifier, or that another definition of the request has.
export const DataAppQueryDefinition = z
  .object({ name: z.string(), entity_id: z.string(), query: DatasetQuery })
  .strict();
export type DataAppQueryDefinition = z.infer<typeof DataAppQueryDefinition>;

/** The questions of an app's YAML files, which its `src/metabase.queries.ts` is generated from. */
export const DataAppQueriesInput = z.object({ queries: z.array(DataAppQueryDefinition) }).strict();
export type DataAppQueriesInput = z.infer<typeof DataAppQueriesInput>;

// Only a server that generates from an app's TypeScript exports takes the collection they belong to.
const DATA_APP_EXPORTS_GATE: InputGate = {
  feature: "dataAppSchemaGeneration",
  effect: "needs",
  when: { kind: "present" },
};

// A `defineQuery` export is Metabase's to read: the request carries it as the one stage of a query.
export const DataAppQueryExport = z
  .object({
    entityId: z.string(),
    query: z.object({ stages: z.tuple([z.object({}).loose()]) }).strict(),
  })
  .strict();
export type DataAppQueryExport = z.infer<typeof DataAppQueryExport>;

/** An app's `defineQuery` exports, by name, which the YAML files of its questions are generated from. */
export const DataAppQueryExportsInput = z
  .object({
    collection: gateInput(z.string(), DATA_APP_EXPORTS_GATE),
    queries: z.record(z.string(), DataAppQueryExport),
  })
  .strict();
export type DataAppQueryExportsInput = z.infer<typeof DataAppQueryExportsInput>;

export const DataAppGenerateQueriesInput = z.union([DataAppQueriesInput, DataAppQueryExportsInput]);
export type DataAppGenerateQueriesInput = z.infer<typeof DataAppGenerateQueriesInput>;

export const DataAppActionDefinition = z
  .object({
    name: z.string(),
    entity_id: z.string(),
    kind: ImplicitActionKind,
    table_id: z.number().int(),
    /** The action's form settings, whose hidden fields and defaults shape the parameters as they shape its runs. */
    visualization_settings: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export type DataAppActionDefinition = z.infer<typeof DataAppActionDefinition>;

/**
 * An HTTP action an app lists, as its YAML file holds it: Metabase declares it with
 * `defineHttpAction`, with the types of its parameters and result.
 */
export const DataAppHttpActionDefinition = z
  .object({
    name: z.string(),
    entity_id: z.string(),
    type: z.literal("http_action"),
    http_action: z.record(z.string(), z.unknown()),
  })
  .strict();
export type DataAppHttpActionDefinition = z.infer<typeof DataAppHttpActionDefinition>;

/**
 * The actions of an app's YAML files, its own and those it lists, which its
 * `src/metabase.actions.ts` is generated from.
 */
export const DataAppActionsInput = z
  .object({ actions: z.array(z.union([DataAppActionDefinition, DataAppHttpActionDefinition])) })
  .strict();
export type DataAppActionsInput = z.infer<typeof DataAppActionsInput>;

export const DataAppActionExport = z
  .object({
    entityId: z.string(),
    kind: ImplicitActionKind,
    table: z.object({ id: z.number().int() }).loose(),
  })
  .strict();
export type DataAppActionExport = z.infer<typeof DataAppActionExport>;

/** An app's `defineAction` exports, by name, which the YAML files of its actions are generated from. */
export const DataAppActionExportsInput = z
  .object({
    collection: gateInput(z.string(), DATA_APP_EXPORTS_GATE),
    actions: z.record(z.string(), DataAppActionExport),
  })
  .strict();
export type DataAppActionExportsInput = z.infer<typeof DataAppActionExportsInput>;

export const DataAppGenerateActionsInput = z.union([
  DataAppActionsInput,
  DataAppActionExportsInput,
]);
export type DataAppGenerateActionsInput = z.infer<typeof DataAppGenerateActionsInput>;

/** What generating from `P` answers: a list of YAML files from exports, else the one generated file. */
export type DataAppGeneratedQueries<P extends DataAppGenerateQueriesInput> =
  P extends DataAppQueryExportsInput ? DataAppGeneratedFiles : DataAppGeneratedQueriesFile;

/** What generating from `P` answers: a list of YAML files from exports, else the one generated file. */
export type DataAppGeneratedActions<P extends DataAppGenerateActionsInput> =
  P extends DataAppActionExportsInput ? DataAppGeneratedFiles : DataAppGeneratedActionsFile;

type DataAppExportsInput = DataAppQueryExportsInput | DataAppActionExportsInput;

/** Whether `input` carries an app's TypeScript exports rather than its YAML files' content. */
export function isDataAppExportsInput(
  input: DataAppGenerateQueriesInput | DataAppGenerateActionsInput,
): input is DataAppExportsInput {
  return "collection" in input;
}

/**
 * The feature a server needs to generate from `input`: each server generates one way, from the YAML
 * files of an app's questions and actions, or from its TypeScript exports.
 */
export function dataAppGenerationFeature(
  input: DataAppGenerateQueriesInput | DataAppGenerateActionsInput,
): FeatureName {
  return isDataAppExportsInput(input) ? "dataAppSchemaGeneration" : "dataAppGeneratedTypeScript";
}
