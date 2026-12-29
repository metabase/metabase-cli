import { z } from "zod";

import type { MetabaseClient } from "@metabase/client/client";
import { ImplicitActionKind } from "@metabase/client/domain/data-action";
import {
  type DataAppActionDefinition,
  DataAppActionExport,
  type DataAppActionExportsInput,
  type DataAppActionsInput,
  type DataAppGeneratedFiles,
  type DataAppQueriesInput,
  type DataAppQueryDefinition,
  type DataAppQueryExport,
  type DataAppQueryExportsInput,
} from "@metabase/client/domain/data-app";
import { ExternalQuery } from "@metabase/client/domain/query";
import { ConfigError } from "@metabase/client/errors";
import { chainRequestFailure, HttpError } from "@metabase/client/http/errors";
import type { RequestOptions } from "@metabase/client/http/transport";
import { parseJson, type ParseJsonOptions } from "@metabase/client/json";
import { featureGap, type ServerProfile } from "@metabase/client/version/profile";

import type { ParsedEntityFile } from "./entities";
import { type DataAppFile, dataAppPaths } from "./index";
import { TablePath, tableQuery, tableQueryTableId } from "./table-query";
import { parseYamlResult } from "./yaml";

/**
 * Whether `server` generates the files of an app's questions and actions from its TypeScript
 * exports, rather than its TypeScript from those files. A server of those majors without the
 * data-apps token is one, so its refusal names the token rather than a version.
 */
export function generatesFromExports(server: ServerProfile): boolean {
  const gap = featureGap(server, "dataAppSchemaGeneration");
  return gap === null || gap.kind === "token";
}

/** What an app runs of each model, as a message names it. */
export const DATA_APP_CONTENT = { Card: "questions", Action: "actions" } as const;

/** The model of the content an app runs from its collection. */
export type DataAppContentModel = keyof typeof DATA_APP_CONTENT;

/** The files of an app's `defineQuery` and `defineAction` exports, each from the app's folder. */
export const DEFINITIONS_FILES = {
  queries: "src/metabase.queries.ts",
  actions: "src/metabase.actions.ts",
} as const;

export type DefinitionsKind = keyof typeof DEFINITIONS_FILES;

export interface DefinitionsCommand {
  command: string;
  args: string[];
}

/**
 * The command that loads the app's TypeScript exports of `kind` with the app's own Vite and prints
 * them as JSON. It runs in the app's folder, after `npm install` there.
 */
export function definitionsCommand(kind: DefinitionsKind): DefinitionsCommand {
  const path = `./${DEFINITIONS_FILES[kind]}`;
  const script = [
    'import { runnerImport } from "vite";',
    `const { module } = await runnerImport(${JSON.stringify(path)}, { configFile: false, logLevel: "silent" });`,
    "console.log(JSON.stringify({ ...module }));",
  ].join("\n");
  return { command: "node", args: ["--input-type=module", "-e", script] };
}

const QueryExports = z.record(z.string(), z.object({ entityId: z.string() }).loose());
const ActionExports = z.record(z.string(), DataAppActionExport);

/**
 * The input that generates the files of an app's questions, from what its `definitionsCommand`
 * printed and the collection its `data_app.yaml` names: each `defineQuery` export is the one stage
 * of a query. A refusal names `source`, by default the file in the app's folder.
 */
export function queryExportsInput(
  stdout: string,
  collection: string,
  { source = DEFINITIONS_FILES.queries }: ParseJsonOptions = {},
): DataAppQueryExportsInput {
  const definitions = parseJson(stdout, QueryExports, { source });
  const queries = Object.fromEntries(
    Object.entries(definitions).map(([name, definition]): [string, DataAppQueryExport] => [
      name,
      { entityId: definition.entityId, query: { stages: [definition] } },
    ]),
  );
  return { collection, queries };
}

/**
 * The input that generates the files of an app's actions, from what its `definitionsCommand` printed
 * and the collection its `data_app.yaml` names. A refusal names `source`, by default the file in the
 * app's folder.
 */
export function actionExportsInput(
  stdout: string,
  collection: string,
  { source = DEFINITIONS_FILES.actions }: ParseJsonOptions = {},
): DataAppActionExportsInput {
  return { collection, actions: parseJson(stdout, ActionExports, { source }) };
}

const SerdesFile = z
  .object({ "serdes/meta": z.array(z.object({ model: z.string() }).loose()) })
  .loose();

function fileModel({ contents }: DataAppFile): string | null {
  const parsed = parseYamlResult(contents, SerdesFile);
  return parsed.ok ? (parsed.value["serdes/meta"].at(-1)?.model ?? null) : null;
}

export interface CollectionChangesInput {
  slug: string;
  model: DataAppContentModel;
  /** The YAML files directly in the app's collection folder, each at its path from the repository root. */
  existing: readonly DataAppFile[];
  /** What the server generated, each file at its path in the app's collection folder. */
  generated: DataAppGeneratedFiles;
}

/** Changes to a repository, at paths from its root. */
export interface CollectionChanges {
  /** Removed before `files` are written, because two names can be one file where case is ignored. */
  removed: string[];
  files: DataAppFile[];
}

/**
 * The changes that make `generated` the app's only `model` content. A file of other content, or one
 * that holds no serialized entity, stays as it is.
 */
export function collectionChanges({
  slug,
  model,
  existing,
  generated,
}: CollectionChangesInput): CollectionChanges {
  const { collectionDir } = dataAppPaths(slug);
  const files = generated.map(({ path, contents }) => ({
    path: `${collectionDir}/${path}`,
    contents,
  }));
  const written = new Set(files.map((file) => file.path));
  const removed = existing
    .filter((file) => !written.has(file.path) && fileModel(file) === model)
    .map((file) => file.path);
  return { removed, files };
}

const ENTITY_ID = z.string().regex(/^[A-Za-z0-9_-]{21}$/, "must be a 21-character entity ID");

/** What a data app reads of a question's serialized file. */
export const SerializedQuestion = z
  .object({
    name: z.string(),
    entity_id: ENTITY_ID,
    dataset_query: ExternalQuery,
  })
  .loose();
export type SerializedQuestion = z.infer<typeof SerializedQuestion>;

const SerializedImplicitActionDetails = z
  .object({ kind: ImplicitActionKind, table_id: TablePath })
  .loose();

/** What a data app reads of an implicit action's serialized file; another type of action has no `implicit`. */
export const SerializedImplicitAction = z
  .object({
    name: z.string(),
    entity_id: ENTITY_ID,
    implicit: z.tuple([SerializedImplicitActionDetails]),
    visualization_settings: z.record(z.string(), z.unknown()).nullish(),
  })
  .loose();
export type SerializedImplicitAction = z.infer<typeof SerializedImplicitAction>;

const NON_ALPHANUMERIC_RUN = /[^A-Za-z0-9]+(.)?/g;
const LEADING_CAPITAL = /^[A-Z]/;
const LEADING_DIGIT = /^[0-9]/;
// As Metabase checks the name of each export it generates.
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

// The words a module can't bind an export to.
const RESERVED_WORDS: ReadonlySet<string> = new Set([
  "arguments",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "eval",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "let",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
]);

const GENERATED_FILE_IMPORTS: ReadonlySet<string> = new Set(["defineAction", "defineQuery"]);

function camelCase(name: string): string {
  return name
    .replace(NON_ALPHANUMERIC_RUN, (_run, next: string | undefined) =>
      next === undefined ? "" : next.toUpperCase(),
    )
    .replace(LEADING_CAPITAL, (first) => first.toLowerCase());
}

function unusableExport(exportName: string): string | null {
  if (exportName === "") {
    return "has no ASCII letter or digit to name its export";
  }
  if (LEADING_DIGIT.test(exportName)) {
    return `would be exported as \`${exportName}\`, which starts with a digit`;
  }
  if (RESERVED_WORDS.has(exportName)) {
    return `would be exported as \`${exportName}\`, a reserved word of JavaScript`;
  }
  if (GENERATED_FILE_IMPORTS.has(exportName)) {
    return `would be exported as \`${exportName}\`, a function the generated file imports`;
  }
  return null;
}

// An app whose questions and actions were written from its TypeScript exports has them named after
// those exports, which keep their names.
function exportNameOf(name: string): string {
  return IDENTIFIER.test(name) && unusableExport(name) === null ? name : camelCase(name);
}

interface NamedEntity {
  name: string;
}

export interface EntityExport<T> extends ParsedEntityFile<T> {
  exportName: string;
}

/**
 * Each of `sources` with the TypeScript export of its entity: its name when that is a JavaScript
 * identifier other than a reserved word or an import of the generated file, so `orders_by_month`
 * stays as it is, and otherwise the ASCII letters and digits of its name in camel case, so
 * `Big orders` is `bigOrders`. Refuses, naming the file, a name that gives no JavaScript
 * identifier, and two names that give one export.
 */
export function entityExports<T extends NamedEntity>(
  sources: readonly ParsedEntityFile<T>[],
): EntityExport<T>[] {
  const fileOf = new Map<string, string>();
  return sources.map(({ file, entity }) => {
    const exportName = exportNameOf(entity.name);
    const unusable = unusableExport(exportName);
    if (unusable !== null) {
      throw new ConfigError(`${file}: the name "${entity.name}" ${unusable}: rename it`);
    }
    const earlier = fileOf.get(exportName);
    if (earlier !== undefined) {
      throw new ConfigError(
        `${earlier} and ${file} would both be exported as \`${exportName}\`: rename one`,
      );
    }
    fileOf.set(exportName, file);
    return { exportName, file, entity };
  });
}

// The instance resolves what an entity's file names, so its refusal names that file.
async function resolveForFile<T>(file: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof HttpError) {
      throw chainRequestFailure(error, `${file}: ${error.userMessage}`);
    }
    throw error;
  }
}

/**
 * The input that generates an app's `src/metabase.queries.ts` from the files of its questions, whose
 * queries the instance resolves one by one.
 */
export async function queryFilesInput(
  client: MetabaseClient,
  questions: readonly ParsedEntityFile<SerializedQuestion>[],
  options: RequestOptions = {},
): Promise<DataAppQueriesInput> {
  const queries: DataAppQueryDefinition[] = [];
  for (const { exportName, file, entity } of entityExports(questions)) {
    const query = await resolveForFile(file, () =>
      client.dataset.instanceQuery(entity.dataset_query, options),
    );
    queries.push({ name: exportName, entity_id: entity.entity_id, query });
  }
  return { queries };
}

/**
 * The input that generates an app's `src/metabase.actions.ts` from the files of its implicit actions,
 * whose tables the instance resolves one by one.
 */
export async function actionFilesInput(
  client: MetabaseClient,
  implicitActions: readonly ParsedEntityFile<SerializedImplicitAction>[],
  options: RequestOptions = {},
): Promise<DataAppActionsInput> {
  const actions: DataAppActionDefinition[] = [];
  for (const { exportName, file, entity } of entityExports(implicitActions)) {
    const [{ kind, table_id }] = entity.implicit;
    const query = await resolveForFile(file, () =>
      client.dataset.instanceQuery(tableQuery(table_id), options),
    );
    actions.push({
      name: exportName,
      entity_id: entity.entity_id,
      kind,
      table_id: tableQueryTableId(query),
      visualization_settings: entity.visualization_settings ?? undefined,
    });
  }
  return { actions };
}
