import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import type { Stats } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";

import { z, type ZodType } from "zod";

import {
  DataAppActionExport,
  type DataAppActionExportsInput,
  type DataAppGeneratedFiles,
  type DataAppQueryExport,
  type DataAppQueryExportsInput,
} from "@metabase/client/domain/data-app";
import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";

import { CodedConfigError } from "./coded-config-error";
import { CURRENT_DIR, type ParsedEntityFile, parseEntity, readEntities } from "./entity-files";
import { ProcessNotFoundError, runProcess } from "./process";
import { parseYaml, parseYamlResult } from "./yaml";

const PackageManifest = z.object({}).loose();

// npm drops a `.gitignore` from a published package, so the template ships it under another name.
const SHIPPED_GITIGNORE = "gitignore";

// The dev preview reads its URL and API key from this file at the repository root.
const LOCAL_ENV_FILE = ".env.local";

export async function ignoreLocalEnv(gitignorePath: string): Promise<void> {
  const text = await readFile(gitignorePath, "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      return "";
    }
    throw error;
  });
  if (text.split("\n").some((line) => line.trim() === LOCAL_ENV_FILE)) {
    return;
  }
  const separator = text === "" || text.endsWith("\n") ? "" : "\n";
  await writeFile(gitignorePath, `${text}${separator}${LOCAL_ENV_FILE}\n`, "utf8");
}

export async function writeProjectFile(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, "utf8");
}

async function statOrNull(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

async function isMissingOrEmpty(dir: string): Promise<boolean> {
  const entry = await statOrNull(dir);
  if (entry === null) {
    return true;
  }
  if (!entry.isDirectory()) {
    throw new ConfigError(`${dir} is not a directory — scaffold into a new or empty directory`);
  }
  return (await readdir(dir)).length === 0;
}

// npm package names are lowercase and URL-safe, and start with neither a dot nor an underscore.
function packageNameFor(dir: string): string {
  const dashed = basename(resolve(dir))
    .toLowerCase()
    .replace(/[^a-z0-9._~-]+/g, "-");
  const name = dashed.replace(/^[-._]+/, "").replace(/-+$/, "");
  if (name === "") {
    throw new ConfigError(
      `cannot name the package after ${dir} — scaffold into a directory whose name has a letter or a digit`,
    );
  }
  return name;
}

async function renamePackage(dir: string, name: string): Promise<void> {
  const path = join(dir, "package.json");
  const manifest = parseJson(await readFile(path, "utf8"), PackageManifest);
  await writeFile(path, `${JSON.stringify({ ...manifest, name }, null, 2)}\n`, "utf8");
}

interface ScaffoldInput {
  dir: string;
  templateDir: string;
}

/** Copies the app template into `dir`, which must be missing or empty, and names its package after `dir`. */
export async function scaffoldDataAppProject({ dir, templateDir }: ScaffoldInput): Promise<void> {
  const packageName = packageNameFor(dir);
  if (!(await isMissingOrEmpty(dir))) {
    throw new ConfigError(`${dir} is not empty — scaffold into a new or empty directory`);
  }
  await cp(templateDir, dir, { recursive: true });
  await rename(join(dir, SHIPPED_GITIGNORE), join(dir, ".gitignore"));
  await renamePackage(dir, packageName);
}

const DATA_APPS_DIR = "data_apps";
const DATA_APP_COLLECTIONS_DIR = "collections/data_apps";
const DATA_ACTIONS_DIR = "collections/data_actions";
const DATA_APP_CONTRACT_VERSION = 1;
const DATA_APP_BUNDLE_PATH = "dist/index.js";
const DATA_APP_MANIFEST_FILE = "data_app.yaml";

// As Metabase slugs a collection's name for its stored slug and its serialized file name.
function slugifyName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_]/g, "_");
}

function collectionName(slug: string): string {
  return `Data App: ${slug}`;
}

export function dataAppDir(slug: string): string {
  return join(DATA_APPS_DIR, slug);
}

function dataAppCollectionDir(slug: string): string {
  return join(DATA_APP_COLLECTIONS_DIR, slugifyName(collectionName(slug)));
}

/** What an app runs of each model, as a message names it. */
export const DATA_APP_CONTENT = { Card: "questions", Action: "actions" } as const;

/** The model of the content an app runs from its collection. */
export type DataAppContentModel = keyof typeof DATA_APP_CONTENT;

const COLLECTION_MODEL = "Collection";

const DataAppCollection = z.object({ collection: z.string() }).loose();

const SerializedCollection = z.object({ entity_id: z.string() }).loose();

// The collection is all that is read of a file before it is selected, so the content of another app
// is never held to the schema this app's is read by.
const CollectionContent = z.object({ collection_id: z.string().nullable().optional() }).loose();

async function readDataAppManifestText(path: string): Promise<string> {
  return readFile(path, "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      throw new ConfigError(`path not found: ${path}`);
    }
    throw error;
  });
}

async function readDataAppCollection(root: string, slug: string): Promise<string> {
  const path = join(root, dataAppDir(slug), DATA_APP_MANIFEST_FILE);
  return parseYaml(await readDataAppManifestText(path), DataAppCollection, { source: path })
    .collection;
}

const DataAppAllowedActions = z
  .object({
    allowed_actions: z
      .array(z.object({ action_id: z.string() }).loose())
      .nullish()
      .transform((entries) => entries ?? []),
  })
  .loose();

const SerializedAction = z.object({ entity_id: z.string() }).loose();

const ListedActionHead = z.object({ name: z.string(), type: z.string() }).loose();

const DeclaredActionType = z.enum(["implicit", "http_action"]);

/** A listed action's file, with the `type` that picks the schema the rest of it is read by. */
export interface ListedActionFile extends ParsedEntityFile<Record<string, unknown>> {
  type: z.infer<typeof DeclaredActionType>;
}

/**
 * The files of the shared actions the app's `data_app.yaml` lists in `allowed_actions`, in its
 * order, from `root`'s `collections/data_actions/`. Refuses a listed entity ID that no file there
 * holds, which an import would refuse too, and an action of a type the app can't declare.
 */
export async function readDataAppListedActions(
  root: string,
  slug: string,
): Promise<ListedActionFile[]> {
  const manifest = join(dataAppDir(slug), DATA_APP_MANIFEST_FILE);
  const path = join(root, manifest);
  const listed = parseYaml(await readDataAppManifestText(path), DataAppAllowedActions, {
    source: path,
  }).allowed_actions;
  if (listed.length === 0) {
    return [];
  }
  const dir = join(root, DATA_ACTIONS_DIR);
  const files =
    (await statOrNull(dir)) === null ? [] : await readEntities([dir], "Action", SerializedAction);
  const byEntityId = new Map(files.map((found) => [found.entity.entity_id, found]));
  return listed.map(({ action_id }) => {
    const found = byEntityId.get(action_id);
    if (found === undefined) {
      throw new ConfigError(
        `${manifest} lists the action ${action_id}, which no file under ${DATA_ACTIONS_DIR}/ holds`,
      );
    }
    const { name, type } = parseEntity(found.entity, ListedActionHead, found.file);
    const declared = DeclaredActionType.safeParse(type);
    if (!declared.success) {
      throw new ConfigError(
        `${manifest} lists the ${type} action ${name} (${found.file}): only implicit and HTTP actions are declared`,
      );
    }
    return { file: found.file, entity: found.entity, type: declared.data };
  });
}

// The folder that holds what a collection holds sits beside the collection's own file, as
// serialization writes them, and is named after it.
async function collectionFolder(dir: string, collection: string): Promise<string | null> {
  const collections = await readEntities([dir], COLLECTION_MODEL, SerializedCollection);
  const found = collections.find(({ entity }) => entity.entity_id === collection);
  return found === undefined ? null : found.file.slice(0, -extname(found.file).length);
}

interface OutsideCollection {
  file: string;
  model: DataAppContentModel;
  collectionId: string | null | undefined;
  collection: string;
}

function outsideCollectionError({
  file,
  model,
  collectionId,
  collection,
}: OutsideCollection): ConfigError {
  const reason =
    collectionId === null || collectionId === undefined
      ? `it has no collection_id, where ${DATA_APP_MANIFEST_FILE} names the collection ${collection}`
      : `its collection_id is ${collectionId}, not ${collection}, the collection ${DATA_APP_MANIFEST_FILE} names`;
  return new ConfigError(
    `${file}: ${reason}: an app runs only the ${DATA_APP_CONTENT[model]} of its own collection`,
  );
}

/**
 * The `model` content under `collections/data_apps/`, from `root`, whose `collection_id` is the
 * collection the app's `data_app.yaml` names, as Metabase and the dev preview select what an app
 * runs: each read by `schema` and kept with its file. Refuses, naming its file, one in the folder of
 * the app's collection that belongs to no collection or to another, which the app can't run.
 */
export async function readDataAppEntities<T>(
  root: string,
  slug: string,
  model: DataAppContentModel,
  schema: ZodType<T>,
): Promise<ParsedEntityFile<T>[]> {
  const collection = await readDataAppCollection(root, slug);
  const dir = join(root, DATA_APP_COLLECTIONS_DIR);
  if ((await statOrNull(dir)) === null) {
    return [];
  }
  const folder = await collectionFolder(dir, collection);
  const entities: ParsedEntityFile<T>[] = [];
  for (const { file, entity } of await readEntities([dir], model, CollectionContent)) {
    const collectionId = entity.collection_id;
    if (collectionId === collection) {
      entities.push({ file, entity: parseEntity(entity, schema, file) });
    } else if (folder !== null && file.startsWith(`${folder}${sep}`)) {
      throw outsideCollectionError({ file, model, collectionId, collection });
    }
  }
  return entities;
}

interface DataAppManifestInput {
  slug: string;
  entityId: string;
  collectionEntityId: string;
}

/** Writes the app's `data_app.yaml` and its collection's YAML file, as an export of the app writes them. */
export async function writeDataAppManifest({
  slug,
  entityId,
  collectionEntityId,
}: DataAppManifestInput): Promise<void> {
  const name = collectionName(slug);
  await writeProjectFile(
    join(dataAppDir(slug), DATA_APP_MANIFEST_FILE),
    [
      "allowed_actions: []",
      "allowed_hosts: []",
      `collection: ${collectionEntityId}`,
      `entity_id: ${entityId}`,
      `name: ${slug}`,
      `path: ${DATA_APP_BUNDLE_PATH}`,
      `slug: ${slug}`,
      `version: ${DATA_APP_CONTRACT_VERSION}`,
      "serdes/meta:",
      "- model: DataApp",
      "",
    ].join("\n"),
  );
  await writeProjectFile(
    `${dataAppCollectionDir(slug)}.yaml`,
    [
      `name: '${name}'`,
      `entity_id: ${collectionEntityId}`,
      `slug: ${slugifyName(name)}`,
      "namespace: data-apps",
      "serdes/meta:",
      "- model: Collection",
      "",
    ].join("\n"),
  );
}

// A server that generates from an app's TypeScript writes the files of its questions and actions
// from the app's `defineQuery` and `defineAction` exports, which the app's own Vite loads.

const SerdesFile = z
  .object({ "serdes/meta": z.array(z.object({ model: z.string() }).loose()) })
  .loose();

async function fileModel(path: string): Promise<string | null> {
  const parsed = parseYamlResult(await readFile(path, "utf8"), SerdesFile, { source: path });
  return parsed.ok ? (parsed.value["serdes/meta"].at(-1)?.model ?? null) : null;
}

/**
 * Replaces the files of the app's collection that hold `model` content with `files`, each at its
 * path in the collection's directory, leaving the files of other content as they are.
 */
export async function writeDataAppCollectionFiles(
  slug: string,
  model: DataAppContentModel,
  files: DataAppGeneratedFiles,
): Promise<string> {
  const dir = dataAppCollectionDir(slug);
  const existing = await readdir(dir).catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      return [];
    }
    throw error;
  });
  for (const name of existing.filter((entry) => entry.endsWith(".yaml"))) {
    if ((await fileModel(join(dir, name))) === model) {
      await rm(join(dir, name));
    }
  }
  for (const file of files) {
    await writeProjectFile(join(dir, file.path), file.contents);
  }
  return dir;
}

const definitionsLoader = (path: string): string =>
  [
    'import { runnerImport } from "vite";',
    `const { module } = await runnerImport(${JSON.stringify(path)}, { configFile: false, logLevel: "silent" });`,
    "console.log(JSON.stringify({ ...module }));",
  ].join("\n");

const DataAppQueryExports = z.record(z.string(), z.object({ entityId: z.string() }).loose());
const DataAppActionExports = z.record(z.string(), DataAppActionExport);

async function loadDefinitions<T>(slug: string, file: string, schema: z.ZodType<T>): Promise<T> {
  const dir = dataAppDir(slug);
  const result = await runProcess("node", ["--input-type=module", "-e", definitionsLoader(file)], {
    cwd: dir,
  }).catch((error: unknown) => {
    if (error instanceof ProcessNotFoundError) {
      throw new CodedConfigError(
        "environment.missing-tool",
        "node is not installed or not on PATH",
      );
    }
    throw error;
  });
  if (result.exitCode !== 0) {
    throw new CodedConfigError(
      "environment.tool-failed",
      `could not load ${join(dir, file)} (run \`npm install\` there first): ${result.stderr.trim()}`,
    );
  }
  return parseJson(result.stdout, schema, { source: join(dir, file) });
}

/**
 * The `defineQuery` exports of the app's `src/metabase.queries.ts`, loaded with the app's own Vite,
 * each as the one stage of a query, with the collection its `data_app.yaml` names.
 */
export async function loadDataAppQueryExports(slug: string): Promise<DataAppQueryExportsInput> {
  const collection = await readDataAppCollection(CURRENT_DIR, slug);
  const definitions = await loadDefinitions(slug, "./src/metabase.queries.ts", DataAppQueryExports);
  const queries = Object.fromEntries(
    Object.entries(definitions).map(([name, definition]): [string, DataAppQueryExport] => [
      name,
      { entityId: definition.entityId, query: { stages: [definition] } },
    ]),
  );
  return { collection, queries };
}

/**
 * The `defineAction` exports of the app's `src/metabase.actions.ts`, loaded with the app's own Vite,
 * with the collection its `data_app.yaml` names.
 */
export async function loadDataAppActionExports(slug: string): Promise<DataAppActionExportsInput> {
  const collection = await readDataAppCollection(CURRENT_DIR, slug);
  const actions = await loadDefinitions(slug, "./src/metabase.actions.ts", DataAppActionExports);
  return { collection, actions };
}
