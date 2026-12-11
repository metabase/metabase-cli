import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import type { Stats } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { z } from "zod";

import {
  DataAppActionDefinition,
  type DataAppGeneratedFile,
} from "@metabase/client/domain/data-app";
import type { HttpActionFile } from "@metabase/client/domain/http-action";
import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";
import { parseJson } from "@metabase/client/json";

import { runProcess } from "./process";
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

export async function statOrNull(path: string): Promise<Stats | null> {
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

export function dataAppCollectionDir(slug: string): string {
  return join(DATA_APP_COLLECTIONS_DIR, slugifyName(collectionName(slug)));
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
    join(dataAppDir(slug), "data_app.yaml"),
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

const NANO_ID_PATTERN = /^[A-Za-z0-9_-]{21}$/;

/** The entity ID of the collection the app's `data_app.yaml` names. */
export async function readDataAppCollectionEntityId(slug: string): Promise<string> {
  const path = join(dataAppDir(slug), "data_app.yaml");
  const collection = (await readFile(path, "utf8"))
    .split("\n")
    .find((line) => line.startsWith("collection:"))
    ?.slice("collection:".length)
    .trim();
  if (collection === undefined || !NANO_ID_PATTERN.test(collection)) {
    throw new ConfigError(`${path} names no collection by its entity ID`);
  }
  return collection;
}

/** The model of the content a generated collection file holds. */
export type DataAppContentModel = "Card" | "Action";

const SerdesFile = z
  .object({ "serdes/meta": z.array(z.object({ model: z.string() }).loose()) })
  .loose();

async function fileModel(path: string): Promise<string | null> {
  const parsed = parseYamlResult(await readFile(path, "utf8"), SerdesFile, { source: path });
  return parsed.ok ? (parsed.value["serdes/meta"].at(-1)?.model ?? null) : null;
}

/**
 * Replaces the files of the app's collection that hold `model` content with `files`, each at its path in the
 * collection's directory, leaving the files of other content as they are.
 */
export async function writeDataAppCollectionFiles(
  slug: string,
  model: DataAppContentModel,
  files: readonly DataAppGeneratedFile[],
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

const modulesLoader = (paths: readonly string[]): string =>
  [
    'import { runnerImport } from "vite";',
    "const modules = [];",
    `for (const path of ${JSON.stringify(paths)}) {`,
    '  const { module } = await runnerImport(path, { configFile: false, logLevel: "silent" });',
    "  modules.push({ path, exports: { ...module } });",
    "}",
    "console.log(JSON.stringify(modules));",
  ].join("\n");

/** A module as `loadModules` answers it: its path as given and its exports. */
export function loadedModule<T>(exports: z.ZodType<T>) {
  return z.object({ path: z.string(), exports }).strict();
}

/**
 * The modules at `paths`, in order, each read by `schema` as `loadedModule` describes it. They load
 * with the Vite of the data app in `dir`, which reads TypeScript on any Node the CLI runs on.
 */
export async function loadModules<T>(
  dir: string,
  paths: readonly string[],
  schema: z.ZodType<T>,
): Promise<T> {
  const source = paths.join(", ");
  const result = await runProcess("node", ["--input-type=module", "-e", modulesLoader(paths)], {
    cwd: dir,
  });
  if (result.exitCode !== 0) {
    throw new ConfigError(
      `could not load ${source} with the Vite of ${dir} (run \`npm install\` there first): ${result.stderr.trim()}`,
    );
  }
  return parseJson(result.stdout, schema, { source });
}

const DataAppQueryDefinitions = z.record(z.string(), z.object({ entityId: z.string() }).loose());
const DataAppActionDefinitions = z.record(z.string(), DataAppActionDefinition);

async function loadDefinitions<T>(slug: string, file: string, schema: z.ZodType<T>): Promise<T> {
  const [module] = await loadModules(dataAppDir(slug), [file], z.tuple([loadedModule(schema)]));
  return module.exports;
}

/** The `defineQuery` exports of the app's `src/metabase.queries.ts`, loaded with the app's own Vite. */
export function loadDataAppQueries(slug: string): Promise<z.infer<typeof DataAppQueryDefinitions>> {
  return loadDefinitions(slug, "./src/metabase.queries.ts", DataAppQueryDefinitions);
}

/** The `defineAction` exports of the app's `src/metabase.actions.ts`, loaded with the app's own Vite. */
export function loadDataAppActions(
  slug: string,
): Promise<z.infer<typeof DataAppActionDefinitions>> {
  return loadDefinitions(slug, "./src/metabase.actions.ts", DataAppActionDefinitions);
}

interface HttpActionFileReplacement {
  root: string;
  source: string;
  file: Pick<HttpActionFile, "path" | "contents">;
}

const ActionFileEntityId = z.object({ entity_id: z.string() }).loose();

function actionEntityId(text: string, source: string): string {
  return parseYaml(text, ActionFileEntityId, { source }).entity_id;
}

async function fileIdentity(path: string): Promise<string | null> {
  try {
    const { dev, ino } = await stat(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * Writes `file` at its path under `root`, the synced repository's root, in place of the action file
 * at `source`, which goes when Metabase names the file differently. Refuses a `source` outside
 * `root`, and to replace a file that holds another action.
 */
export async function replaceHttpActionFile({
  root,
  source,
  file,
}: HttpActionFileReplacement): Promise<void> {
  const from = resolve(root, source);
  const fromRoot = relative(root, from);
  if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    throw new ConfigError(
      `${source} is outside ${root}: run this from the root of the synced repository`,
    );
  }
  const target = resolve(root, file.path);
  const [sourceId, targetId] = await Promise.all([fileIdentity(from), fileIdentity(target)]);
  // On a disk that ignores case, a name that differs only in case is the same file: writing the new
  // path and removing the old one would remove what was just written.
  if (targetId !== null && targetId === sourceId) {
    await writeFile(from, file.contents, "utf8");
    if (from !== target) {
      await rename(from, target);
    }
    return;
  }
  if (targetId !== null) {
    const theirs = actionEntityId(await readFile(target, "utf8"), file.path);
    if (theirs !== actionEntityId(file.contents, file.path)) {
      throw new ConfigError(
        `${file.path} holds another action (entity ID ${theirs}): rename this action, or remove that file if its action is gone`,
      );
    }
  }
  await writeProjectFile(target, file.contents);
  await rm(from);
}
