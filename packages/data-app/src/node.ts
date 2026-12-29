import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";

import { DataAppSlug } from "@metabase/client/domain/data-app";
import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";

import {
  type DataAppFile,
  type DataAppPaths,
  dataAppPaths,
  manifestFiles,
  templateFiles,
} from "./index";

const GITIGNORE_FILE = ".gitignore";

// The dev preview reads its URL and API key from this file at the repository root.
const LOCAL_ENV_FILE = ".env.local";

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
