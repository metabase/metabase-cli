import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";

import { z } from "zod";

import { HttpActionType } from "@metabase/client/domain/http-action";
import { ConfigError, isFileNotFoundError, ValidationError } from "@metabase/client/errors";

import { loadedModule, loadModules, statOrNull } from "./data-app-project";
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

interface LoadedDefinition {
  file: string;
  exportName: string;
  definition: HttpActionDefinitionInput;
}

function emptyWhenMissing(error: unknown): string[] {
  if (isFileNotFoundError(error)) {
    return [];
  }
  throw error;
}

/** Every `metabase.http-actions.ts` under `collections/data_actions/`, relative to `root`, sorted. */
export async function findDefinitionFiles(root: string): Promise<string[]> {
  const entries = await readdir(join(root, DATA_ACTIONS_DIR), { recursive: true }).catch(
    emptyWhenMissing,
  );
  return entries
    .filter((entry) => basename(entry) === DEFINITION_FILE)
    .map((entry) => join(DATA_ACTIONS_DIR, entry))
    .toSorted();
}

// Node 20.6 strips no types, and the repository's package.json may make `.js` CommonJS, so the
// definitions load as a data app's code does: with its Vite.
async function viteAppDir(root: string): Promise<string> {
  const slugs = await readdir(join(root, DATA_APPS_DIR)).catch(emptyWhenMissing);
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
