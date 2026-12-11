import type { Dirent } from "node:fs";
import { readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { z } from "zod";

import { HttpActionType } from "@metabase/client/domain/http-action";
import type { HttpServiceFile } from "@metabase/client/domain/http-service";
import { ConfigError, isFileNotFoundError, ValidationError } from "@metabase/client/errors";

import {
  dataAppDir,
  loadedModule,
  loadModules,
  statOrNull,
  writeProjectFile,
} from "./data-app-project";
import { parseYaml } from "./yaml";

const DATA_ACTIONS_DIR = join("collections", "data_actions");
const DEFINITION_FILE = "metabase.http-actions.ts";

const DATA_APPS_DIR = "data_apps";

/**
 * An HTTP action as a definition file exports it: the keys of its YAML file but `collection_id`,
 * which its folder decides. Metabase checks the rest, so only what tells an action apart is read.
 */
const HttpActionDefinitionInput = z
  .object({ type: HttpActionType, entity_id: z.string().optional() })
  .loose();
type HttpActionDefinitionInput = z.infer<typeof HttpActionDefinitionInput>;

const HttpActionExport = z.object({ type: HttpActionType }).loose();

const DefinitionModules = z.array(loadedModule(z.record(z.string(), z.unknown())));

export interface LoadedDefinition {
  file: string;
  exportName: string;
  definition: HttpActionDefinitionInput;
}

function emptyWhenMissing<T>(error: unknown): T[] {
  if (isFileNotFoundError(error)) {
    return [];
  }
  throw error;
}

/** Every `metabase.http-actions.ts` under `collections/data_actions/`, relative to `root`, sorted. */
export async function findDefinitionFiles(root: string): Promise<string[]> {
  const entries = await readdir(join(root, DATA_ACTIONS_DIR), { recursive: true }).catch(
    emptyWhenMissing<string>,
  );
  return entries
    .filter((entry) => basename(entry) === DEFINITION_FILE)
    .map((entry) => join(DATA_ACTIONS_DIR, entry))
    .toSorted();
}

// Node 20.6 strips no types, and the repository's package.json may make `.js` CommonJS, so the
// definitions load as a data app's code does: with its Vite.
async function viteAppDir(root: string): Promise<string> {
  const entries = await readdir(join(root, DATA_APPS_DIR), { withFileTypes: true }).catch(
    emptyWhenMissing<Dirent>,
  );
  const slugs = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  for (const slug of slugs.toSorted()) {
    const dir = join(root, DATA_APPS_DIR, slug);
    if ((await statOrNull(join(dir, "node_modules", "vite", "package.json"))) !== null) {
      return dir;
    }
  }
  throw new ConfigError(
    "Install a data app's dependencies (`npm install` in `data_apps/<slug>`) first: definitions load with its Vite.",
  );
}

function definitionOf(file: string, exportName: string, value: unknown): LoadedDefinition | null {
  if (!HttpActionExport.safeParse(value).success) {
    return null;
  }
  const parsed = HttpActionDefinitionInput.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(
      `${file}: the export ${exportName} is not an HTTP action's definition`,
      { source: file, zodIssues: parsed.error.issues },
    );
  }
  return { file, exportName, definition: parsed.data };
}

/**
 * The HTTP action definitions the `files` (relative to `root`) export, file by file: each export
 * whose `type` is `http_action`. Other exports are left out.
 */
export async function loadDefinitionFiles(
  root: string,
  files: readonly string[],
): Promise<LoadedDefinition[]> {
  const dir = await viteAppDir(root);
  const modules = await loadModules(
    dir,
    files.map((file) => join(root, file)),
    DefinitionModules,
  );
  return modules.flatMap(({ path, exports }) => {
    const file = relative(root, path);
    return Object.entries(exports).flatMap(([exportName, value]) => {
      const definition = definitionOf(file, exportName, value);
      return definition === null ? [] : [definition];
    });
  });
}

// An app's own file, which exports the definitions it runs.
const APP_DEFINITION_FILE = `./src/${DEFINITION_FILE}`;

/**
 * The entity IDs of the HTTP actions the app's `src/metabase.http-actions.ts` exports, once each
 * and in byte order, loaded with the app's own Vite; null for an app without that file, made before
 * it.
 */
export async function loadDataAppHttpActionIds(slug: string): Promise<string[] | null> {
  const dir = dataAppDir(slug);
  const file = join(dir, "src", DEFINITION_FILE);
  if ((await statOrNull(file)) === null) {
    return null;
  }
  const [{ exports }] = await loadModules(
    dir,
    [APP_DEFINITION_FILE],
    z.tuple([loadedModule(z.record(z.string(), z.unknown()))]),
  );
  const ids = Object.entries(exports).flatMap(([exportName, value]) => {
    const loaded = definitionOf(file, exportName, value);
    if (loaded === null) {
      return [];
    }
    if (loaded.definition.entity_id === undefined) {
      throw new ConfigError(
        `${file}: the export ${exportName} has no entity_id: export the definitions of the folders under collections/data_actions/.`,
      );
    }
    return [loaded.definition.entity_id];
  });
  return [...new Set(ids)].toSorted();
}

const FolderFile = z.object({ entity_id: z.string() }).loose();

/**
 * The entity ID of the folder holding the definition file `file`: that of its folder's file,
 * `<folder>.yaml` beside the folder's directory, or null at the Data actions root.
 */
export async function folderCollectionId(root: string, file: string): Promise<string | null> {
  const folder = dirname(file);
  if (folder === DATA_ACTIONS_DIR) {
    return null;
  }
  const path = `${folder}.yaml`;
  const text = await readFile(join(root, path), "utf8").catch((error: unknown) => {
    if (isFileNotFoundError(error)) {
      throw new ConfigError(`Write the folder's file \`${path}\` first.`);
    }
    throw error;
  });
  return parseYaml(text, FolderFile, { source: path }).entity_id;
}

const ActionFileHead = z
  .object({ type: z.string().optional(), entity_id: z.string().optional() })
  .loose();

/** An HTTP action file of the repository: its path, relative to the root, and its action's entity ID. */
export interface HttpActionYamlFile {
  path: string;
  entityId: string;
}

/** Every HTTP action file under `collections/data_actions/`, at any depth, sorted by path. */
export async function findHttpActionFiles(root: string): Promise<HttpActionYamlFile[]> {
  const entries = await readdir(join(root, DATA_ACTIONS_DIR), { recursive: true }).catch(
    emptyWhenMissing<string>,
  );
  const files: HttpActionYamlFile[] = [];
  for (const entry of entries.filter((name) => name.endsWith(".yaml")).toSorted()) {
    const path = join(DATA_ACTIONS_DIR, entry);
    const head = parseYaml(await readFile(join(root, path), "utf8"), ActionFileHead, {
      source: path,
    });
    if (head.type !== "http_action") {
      continue;
    }
    if (head.entity_id === undefined) {
      throw new ConfigError(`${path} holds an HTTP action without an entity_id`);
    }
    files.push({ path, entityId: head.entity_id });
  }
  return files;
}

/** An HTTP action file Metabase generated: its name in `dir`, the definition file's directory. */
export interface GeneratedHttpActionFile {
  dir: string;
  entityId: string;
  fileName: string;
  contents: string;
}

interface HttpActionFilesChange<T extends GeneratedHttpActionFile> {
  // Each with the files of its action it took the place of.
  written: { file: T; path: string; replaced: string[] }[];
  refused: { file: T; reason: string }[];
  removed: string[];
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

interface Target<T> {
  file: T;
  entityId: string;
  path: string;
  // The file already at `path`: an HTTP action's, something else's, or none.
  occupant: HttpActionYamlFile | "other" | null;
}

function conflictOf<T>(
  target: Target<T>,
  targets: readonly Target<T>[],
  kept: ReadonlySet<string>,
): string | null {
  const sharing = targets.find((other) => other !== target && other.path === target.path);
  if (sharing !== undefined) {
    return `${target.path} is also the file of the action ${sharing.entityId}: give one of them another name.`;
  }
  if (target.occupant === "other") {
    return `${target.path} holds something other than an HTTP action: give the action another name.`;
  }
  const holder = target.occupant?.entityId;
  if (holder !== undefined && holder !== target.entityId && kept.has(holder)) {
    return `${target.path} holds the action ${holder}, whose definition was refused: give this action another name, or fix that one first.`;
  }
  return null;
}

/**
 * Replaces the HTTP action files of the repository at `root`, `existing`, with `generated`: each is
 * written as its file name in its directory, and every other file goes but those of the actions in
 * `kept`, whose definitions were refused. A generated file that would take the place of another
 * action's that stays, or of a file that isn't an HTTP action's, or that two actions share, is
 * refused, and its action's files stay too.
 */
export async function replaceHttpActionFiles<T extends GeneratedHttpActionFile>(
  root: string,
  existing: readonly HttpActionYamlFile[],
  generated: readonly T[],
  kept: ReadonlySet<string>,
): Promise<HttpActionFilesChange<T>> {
  const byIdentity = new Map<string, HttpActionYamlFile>();
  for (const file of existing) {
    const identity = await fileIdentity(join(root, file.path));
    if (identity !== null) {
      byIdentity.set(identity, file);
    }
  }
  const targets: Target<T>[] = [];
  for (const file of generated) {
    const path = join(file.dir, file.fileName);
    // On a disk that ignores case, a name that differs only in case is the same file.
    const identity = await fileIdentity(join(root, path));
    const occupant = identity === null ? null : (byIdentity.get(identity) ?? "other");
    targets.push({ file, entityId: file.entityId, path, occupant });
  }

  const staying = new Set(kept);
  const refused: HttpActionFilesChange<T>["refused"] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const target of targets.filter(({ entityId }) => !staying.has(entityId))) {
      const reason = conflictOf(target, targets, staying);
      if (reason !== null) {
        refused.push({ file: target.file, reason });
        staying.add(target.entityId);
        changed = true;
      }
    }
  }

  const writing = targets.filter(({ entityId }) => !staying.has(entityId));
  const written = new Set<string>();
  for (const target of writing) {
    const path = join(root, target.path);
    await writeProjectFile(path, target.file.contents);
    const occupant = target.occupant;
    if (occupant !== null && occupant !== "other" && occupant.path !== target.path) {
      await rename(join(root, occupant.path), path);
    }
    const identity = await fileIdentity(path);
    if (identity !== null) {
      written.add(identity);
    }
  }

  const leaving = existing.filter(({ entityId }) => !staying.has(entityId));
  for (const file of leaving) {
    const identity = await fileIdentity(join(root, file.path));
    // A file written over, or renamed in place, is the new one.
    if (identity !== null && !written.has(identity)) {
      await rm(join(root, file.path));
    }
  }

  return {
    written: writing.map(({ file, entityId, path }) => ({
      file,
      path,
      replaced: leaving
        .filter((old) => old.entityId === entityId && old.path !== path)
        .map((old) => old.path),
    })),
    refused,
    removed: leaving
      .filter((file) => !writing.some(({ entityId }) => entityId === file.entityId))
      .map((file) => file.path),
  };
}

const ActionFileKeys = z.record(z.string(), z.unknown());

const ActionFileNamed = z.object({ type: HttpActionType, name: z.string() }).loose();

// The folder gives an action its collection, and serdes/meta is the export's own.
const KEYS_NOT_DEFINED = new Set(["collection_id", "serdes/meta"]);

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function exportNameOf(name: string): string {
  if (IDENTIFIER.test(name)) {
    return name;
  }
  const words = name.split(/[^A-Za-z0-9]+/).filter((word) => word !== "");
  const camel = words
    .map((word, index) =>
      index === 0
        ? word.charAt(0).toLowerCase() + word.slice(1)
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join("");
  return IDENTIFIER.test(camel) ? camel : `_${camel}`;
}

/**
 * The HTTP action file `text`, read from `source`, as an export of its folder's
 * `metabase.http-actions.ts`: the file's keys in its order but `collection_id` and `serdes/meta`,
 * named after the action.
 */
export function definitionSource(text: string, source: string): string {
  const keys = parseYaml(text, ActionFileKeys, { source });
  const named = ActionFileNamed.safeParse(keys);
  if (!named.success) {
    throw new ConfigError(
      `${source} isn't an HTTP action's file: it has no type http_action and name.`,
    );
  }
  const definition = Object.fromEntries(
    Object.entries(keys).filter(([key]) => !KEYS_NOT_DEFINED.has(key)),
  );
  return `export const ${exportNameOf(named.data.name)} = ${JSON.stringify(definition, null, 2)} as const;`;
}

/** `source` relative to `root`, the synced repository's root; refused outside it. */
export function pathInRoot(root: string, source: string): string {
  const fromRoot = relative(root, resolve(root, source));
  if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
    throw new ConfigError(
      `${source} is outside ${root}: run this from the root of the synced repository`,
    );
  }
  return fromRoot;
}

const ServiceFileEntityId = z.object({ entity_id: z.string() }).loose();

function serviceEntityId(text: string, source: string): string {
  return parseYaml(text, ServiceFileEntityId, { source }).entity_id;
}

/**
 * Writes `file` at its path under `root`, the synced repository's root, in place of the service
 * file at `source`, relative to `root`, which goes when Metabase names the file differently.
 * Refuses to replace a file that holds another service.
 */
export async function replaceServiceFile(
  root: string,
  source: string,
  file: HttpServiceFile,
): Promise<void> {
  const from = join(root, source);
  const target = join(root, file.path);
  const [sourceId, targetId] = await Promise.all([fileIdentity(from), fileIdentity(target)]);
  // On a disk that ignores case, a name that differs only in case is the same file: writing the new
  // path and removing the old one would remove what was just written.
  if (targetId !== null && targetId === sourceId) {
    await writeProjectFile(from, file.contents);
    if (from !== target) {
      await rename(from, target);
    }
    return;
  }
  if (targetId !== null) {
    const theirs = serviceEntityId(await readFile(target, "utf8"), file.path);
    if (theirs !== serviceEntityId(file.contents, file.path)) {
      throw new ConfigError(
        `${file.path} holds another service (entity ID ${theirs}): rename this service, or remove that file if its service is gone`,
      );
    }
  }
  await writeProjectFile(target, file.contents);
  await rm(from);
}
