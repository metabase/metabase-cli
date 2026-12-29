import { lstat, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, posix, sep } from "node:path";

import { z, type ZodType } from "zod";

import {
  type DataAppActionExportsInput,
  type DataAppGeneratedFile,
  type DataAppGeneratedFiles,
  type DataAppQueryExportsInput,
  DataAppSlug,
} from "@metabase/client/domain/data-app";
import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";

import { type ParsedEntityFile, parseEntity, readEntities } from "./entities";
import { DefinitionsLoadError, NodeNotFoundError } from "./errors";
import {
  actionExportsInput,
  collectionChanges,
  DATA_APP_CONTENT,
  type DataAppContentModel,
  DEFINITIONS_FILES,
  definitionsCommand,
  type DefinitionsKind,
  queryExportsInput,
} from "./generate";
import {
  DATA_APP_MANIFEST_FILE,
  type DataAppFile,
  type DataAppPaths,
  dataAppPaths,
  manifestFiles,
  templateFiles,
} from "./index";
import { parseYaml } from "./yaml";

const GITIGNORE_FILE = ".gitignore";

// The dev preview reads its URL and API key from this file at the repository root.
const LOCAL_ENV_FILE = ".env.local";

const YAML_EXTENSION = ".yaml";

// A slug Metabase rejects can hold a `..` that leads out of the repository.
function checkedAppPaths(slug: string): DataAppPaths {
  const result = DataAppSlug.safeParse(slug);
  if (!result.success) {
    const reasons = result.error.issues.map((issue) => issue.message).join("; ");
    throw new ConfigError(`slug "${slug}" ${reasons}`);
  }
  return dataAppPaths(result.data);
}

async function nullIfMissing<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

async function isMissingOrEmpty(dir: string): Promise<boolean> {
  const entry = await nullIfMissing(lstat(dir));
  if (entry === null) {
    return true;
  }
  if (entry.isSymbolicLink()) {
    throw new ConfigError(`${dir} is a symbolic link — scaffold into a new or empty directory`);
  }
  if (!entry.isDirectory()) {
    throw new ConfigError(`${dir} is not a directory — scaffold into a new or empty directory`);
  }
  return (await readdir(dir)).length === 0;
}

async function readTemplate(templateDir: string, folder = ""): Promise<DataAppFile[]> {
  const entries = await readdir(join(templateDir, folder), { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry): Promise<DataAppFile[]> => {
      const path = posix.join(folder, entry.name);
      if (entry.isDirectory()) {
        return readTemplate(templateDir, path);
      }
      return [{ path, contents: await readFile(join(templateDir, path), "utf8") }];
    }),
  );
  return files.flat();
}

async function writeFiles(root: string, files: readonly DataAppFile[]): Promise<void> {
  for (const { path, contents } of files) {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, contents, "utf8");
  }
}

export interface ScaffoldDataAppInput {
  /** The root of the repository that gets the app. */
  root: string;
  slug: string;
  templateDir: string;
  entityId: string;
  collectionEntityId: string;
}

/**
 * Writes a new app into the repository at `root`: the template's files into the app's folder, which
 * must be missing or empty and no link, then its collection's file and its `data_app.yaml`. The app is
 * named after its slug and allows no action. A template holds text files only: each is read as UTF-8.
 */
export async function scaffoldDataApp({
  root,
  slug,
  templateDir,
  entityId,
  collectionEntityId,
}: ScaffoldDataAppInput): Promise<void> {
  const dir = join(root, checkedAppPaths(slug).dir);
  if (!(await isMissingOrEmpty(dir))) {
    throw new ConfigError(`${dir} is not empty — scaffold into a new or empty directory`);
  }
  const template = await readTemplate(templateDir);
  await writeFiles(root, templateFiles({ slug, template }));
  await writeFiles(
    root,
    manifestFiles({ slug, name: slug, entityId, collectionEntityId, allowedActions: [] }),
  );
}

/** Adds `.env.local`, which holds the dev preview's API key, to the `.gitignore` at `root`, once. */
export async function ignoreLocalEnv(root: string): Promise<void> {
  const path = join(root, GITIGNORE_FILE);
  const text = await readFile(path, "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      return "";
    }
    throw error;
  });
  if (text.split("\n").some((line) => line.trim() === LOCAL_ENV_FILE)) {
    return;
  }
  const separator = text === "" || text.endsWith("\n") ? "" : "\n";
  await writeFile(path, `${text}${separator}${LOCAL_ENV_FILE}\n`, "utf8");
}

const COLLECTION_MODEL = "Collection";

const DataAppCollection = z.object({ collection: z.string() }).loose();

const SerializedCollection = z.object({ entity_id: z.string() }).loose();

// The collection is all that is read of a file before it is selected, so the content of another app
// is never held to the schema this app's is read by.
const CollectionContent = z.object({ collection_id: z.string().nullable().optional() }).loose();

/** The entity ID of the collection the app's `data_app.yaml` names. */
export async function readDataAppCollection(root: string, slug: string): Promise<string> {
  const path = join(root, checkedAppPaths(slug).manifest);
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
): Promise<ParsedEntityFile<T>[]> {
  const collection = await readDataAppCollection(root, slug);
  const dir = dirname(join(root, checkedAppPaths(slug).collectionDir));
  if ((await nullIfMissing(stat(dir))) === null) {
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

async function readCollectionFiles(root: string, slug: string): Promise<DataAppFile[]> {
  const { collectionDir } = checkedAppPaths(slug);
  const names = await readdir(join(root, collectionDir)).catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      return [];
    }
    throw error;
  });
  return Promise.all(
    names
      .filter((name) => name.endsWith(YAML_EXTENSION))
      .map(async (name) => {
        const path = `${collectionDir}/${name}`;
        return { path, contents: await readFile(join(root, path), "utf8") };
      }),
  );
}

export interface WriteCollectionFilesInput {
  root: string;
  slug: string;
  model: DataAppContentModel;
  /** What the server generated, each file at its path in the app's collection folder. */
  generated: DataAppGeneratedFiles;
}

/**
 * Replaces the files of the app's collection that hold `model` content with `generated`, leaving the
 * files of other content as they are.
 */
export async function writeCollectionFiles({
  root,
  slug,
  model,
  generated,
}: WriteCollectionFilesInput): Promise<void> {
  const existing = await readCollectionFiles(root, slug);
  const { removed, files } = collectionChanges({ slug, model, existing, generated });
  // A write into an existing file fails on a read-only one and follows a link out of the collection.
  for (const path of [...removed, ...files.map((file) => file.path)]) {
    await rm(join(root, path), { force: true });
  }
  await writeFiles(root, files);
}

async function writeProjectFiles(
  root: string,
  slug: string,
  files: readonly DataAppFile[],
): Promise<void> {
  const { dir } = checkedAppPaths(slug);
  await writeFiles(
    root,
    files.map(({ path, contents }) => ({ path: `${dir}/${path}`, contents })),
  );
}

/** Writes the schema files a server generated, each at its path in the app's folder. */
export async function writeSchemaFiles(
  root: string,
  slug: string,
  files: DataAppGeneratedFiles,
): Promise<void> {
  await writeProjectFiles(root, slug, files);
}

/** Writes the TypeScript a server generated from the app's YAML files, at its path in the app's folder. */
export async function writeDefinitionsFile(
  root: string,
  slug: string,
  file: DataAppGeneratedFile,
): Promise<void> {
  await writeProjectFiles(root, slug, [file]);
}

export interface RunCommandOptions {
  cwd: string;
  signal: AbortSignal;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  /** `null` when a signal ended the command. */
  exitCode: number | null;
}

/**
 * Runs a command to its end, whatever its exit code. It rejects once `signal` aborts, with the
 * command stopped, and with Node's own `ENOENT` error when the command isn't on `PATH`.
 */
export type RunCommand = (
  command: string,
  args: readonly string[],
  options: RunCommandOptions,
) => Promise<CommandResult>;

export interface LoadExportsInput {
  root: string;
  slug: string;
  run: RunCommand;
  signal: AbortSignal;
}

interface LoadedDefinitions {
  stdout: string;
  source: string;
}

async function loadDefinitions(
  kind: DefinitionsKind,
  { root, slug, run, signal }: LoadExportsInput,
): Promise<LoadedDefinitions> {
  const cwd = join(root, checkedAppPaths(slug).dir);
  const source = join(cwd, DEFINITIONS_FILES[kind]);
  const { command, args } = definitionsCommand(kind);
  const result = await run(command, args, { cwd, signal }).catch((error: unknown) => {
    signal.throwIfAborted();
    if (isFileNotFoundError(error)) {
      throw new NodeNotFoundError();
    }
    throw error;
  });
  if (result.exitCode !== 0) {
    throw new DefinitionsLoadError(source, result.stderr);
  }
  return { stdout: result.stdout, source };
}

/**
 * The `defineQuery` exports of the app's `src/metabase.queries.ts`, loaded with the app's own Vite,
 * with the collection its `data_app.yaml` names. An abort rejects with the signal's own reason.
 */
export async function loadQueryExports(input: LoadExportsInput): Promise<DataAppQueryExportsInput> {
  const collection = await readDataAppCollection(input.root, input.slug);
  const { stdout, source } = await loadDefinitions("queries", input);
  return queryExportsInput(stdout, collection, { source });
}

/**
 * The `defineAction` exports of the app's `src/metabase.actions.ts`, loaded with the app's own Vite,
 * with the collection its `data_app.yaml` names. An abort rejects with the signal's own reason.
 */
export async function loadActionExports(
  input: LoadExportsInput,
): Promise<DataAppActionExportsInput> {
  const collection = await readDataAppCollection(input.root, input.slug);
  const { stdout, source } = await loadDefinitions("actions", input);
  return actionExportsInput(stdout, collection, { source });
}
