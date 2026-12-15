import { cp, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import type { Stats } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";

import { z, type ZodType } from "zod";

import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";

import { type EntityFile, parseEntity, readEntities } from "./entity-files";
import { parseYaml } from "./yaml";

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

// What an app runs of each model, as a refusal names it.
const DATA_APP_CONTENT = { Card: "questions", Action: "actions" } as const;

/** The model of the content an app runs from its collection. */
export type DataAppContentModel = keyof typeof DATA_APP_CONTENT;

const COLLECTION_MODEL = "Collection";

const DataAppCollection = z.object({ collection: z.string() }).loose();

const SerializedCollection = z.object({ entity_id: z.string() }).loose();

// The collection is all that is read of a file before it is selected, so the content of another app
// is never held to the schema this app's is read by.
const CollectionContent = z.object({ collection_id: z.string().nullable().optional() }).loose();

async function readDataAppCollection(root: string, slug: string): Promise<string> {
  const path = join(root, dataAppDir(slug), DATA_APP_MANIFEST_FILE);
  const text = await readFile(path, "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      throw new ConfigError(`path not found: ${path}`);
    }
    throw error;
  });
  return parseYaml(text, DataAppCollection, { source: path }).collection;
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
): Promise<EntityFile<T>[]> {
  const collection = await readDataAppCollection(root, slug);
  const dir = join(root, DATA_APP_COLLECTIONS_DIR);
  if ((await statOrNull(dir)) === null) {
    return [];
  }
  const folder = await collectionFolder(dir, collection);
  const entities: EntityFile<T>[] = [];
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
