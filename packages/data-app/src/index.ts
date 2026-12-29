import { stringify } from "yaml";
import { z } from "zod";

import { parseJson } from "./json";

const DATA_APPS_DIR = "data_apps";
const DATA_APP_COLLECTIONS_DIR = "collections/data_apps";
/** The name of an app's manifest, in the app's folder. */
export const DATA_APP_MANIFEST_FILE = "data_app.yaml";
const DATA_APP_BUNDLE_PATH = "dist/index.js";
const DATA_APP_CONTRACT_VERSION = 1;

/** The places of a data app's files, each from the repository root, with `/` on every platform. */
export interface DataAppPaths {
  /** The app's project folder. */
  dir: string;
  manifest: string;
  bundle: string;
  collectionFile: string;
  /** The folder of what the app's collection holds, beside the collection's own file. */
  collectionDir: string;
}

/** A text file, at a path with `/` on every platform. */
export interface DataAppFile {
  path: string;
  contents: string;
}

// As Metabase slugs a collection's name for its stored slug and its serialized file name.
function slugifyName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_]/g, "_");
}

function collectionName(slug: string): string {
  return `Data App: ${slug}`;
}

/** The paths of the app `slug`, a slug Metabase accepts. */
export function dataAppPaths(slug: string): DataAppPaths {
  const dir = `${DATA_APPS_DIR}/${slug}`;
  const collectionDir = `${DATA_APP_COLLECTIONS_DIR}/${slugifyName(collectionName(slug))}`;
  return {
    dir,
    manifest: `${dir}/${DATA_APP_MANIFEST_FILE}`,
    bundle: `${dir}/${DATA_APP_BUNDLE_PATH}`,
    collectionFile: `${collectionDir}.yaml`,
    collectionDir,
  };
}

const PACKAGE_FILE = "package.json";
const LOCKFILE = "package-lock.json";

// npm leaves a `.gitignore` out of a published package, and electron-builder leaves both files out of
// an app, so a template ships them under other names.
const SHIPPED_NAMES = new Map([
  ["gitignore", ".gitignore"],
  ["package-lock", LOCKFILE],
]);

// Names no key, so that a parsed object keeps the order of its keys.
const JsonObject = z.object({}).loose();

function toJsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function renamePackage(text: string, name: string): string {
  return toJsonText({ ...parseJson(text, JsonObject), name });
}

// npm writes the package's name into its lockfile twice: at the top, and in the root package's
// entry, whose key is "".
function renameLockfile(text: string, name: string): string {
  const lockfile = parseJson(text, JsonObject);
  const packages = JsonObject.parse(lockfile["packages"]);
  const rootPackage = JsonObject.parse(packages[""]);
  return toJsonText({
    ...lockfile,
    name,
    packages: { ...packages, "": { ...rootPackage, name } },
  });
}

function nameAfterSlug(path: string, contents: string, slug: string): string {
  switch (path) {
    case PACKAGE_FILE: {
      return renamePackage(contents, slug);
    }
    case LOCKFILE: {
      return renameLockfile(contents, slug);
    }
    default: {
      return contents;
    }
  }
}

export interface TemplateFilesInput {
  slug: string;
  /** The template's files, each at a path that stays in the template's folder. */
  template: readonly DataAppFile[];
}

/**
 * The files of a new app's project, each at its path from the repository root: the template's, with
 * the package named after the slug. A `..` segment of a template path is kept, so the caller gives
 * only paths that stay in the template's folder.
 */
export function templateFiles({ slug, template }: TemplateFilesInput): DataAppFile[] {
  const { dir } = dataAppPaths(slug);
  return template.map((file) => {
    const path = SHIPPED_NAMES.get(file.path) ?? file.path;
    return { path: `${dir}/${path}`, contents: nameAfterSlug(path, file.contents, slug) };
  });
}

// Metabase reads and writes serialized files as YAML 1.1, where a bare `yes`, `off` or `2024` is no
// string. The rest of the options lay a file out as its export does.
function serialize(value: unknown): string {
  return stringify(value, { version: "1.1", lineWidth: 0, singleQuote: true, indentSeq: false });
}

export interface ManifestFilesInput {
  slug: string;
  /** The app's name, as people see it. */
  name: string;
  entityId: string;
  collectionEntityId: string;
  /** `null` leaves the key out, for a Metabase that doesn't know it. */
  allowedActions: readonly string[] | null;
}

/**
 * The file of the app's collection and the app's manifest, `data_app.yaml`, each at its path from the
 * repository root, as an export of the app writes them.
 */
export function manifestFiles({
  slug,
  name,
  entityId,
  collectionEntityId,
  allowedActions,
}: ManifestFilesInput): DataAppFile[] {
  const { manifest, collectionFile } = dataAppPaths(slug);
  const appCollectionName = collectionName(slug);
  return [
    {
      path: collectionFile,
      contents: serialize({
        name: appCollectionName,
        entity_id: collectionEntityId,
        slug: slugifyName(appCollectionName),
        namespace: "data-apps",
        "serdes/meta": [{ model: "Collection" }],
      }),
    },
    {
      path: manifest,
      contents: serialize({
        ...(allowedActions === null ? {} : { allowed_actions: allowedActions }),
        allowed_hosts: [],
        collection: collectionEntityId,
        entity_id: entityId,
        name,
        path: DATA_APP_BUNDLE_PATH,
        slug,
        version: DATA_APP_CONTRACT_VERSION,
        "serdes/meta": [{ model: "DataApp" }],
      }),
    },
  ];
}
