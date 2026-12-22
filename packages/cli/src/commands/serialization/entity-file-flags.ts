import type { SerializationEntityFilePatterns } from "@metabase/client/domain/serialization";
import { ConfigError } from "@metabase/client/errors";

import {
  archiveFiles,
  CURRENT_DIR,
  type EntityFile,
  type EntityFileSelection,
  readEntityFiles,
  selectEntityFiles,
} from "../../runtime/entity-files";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { interruptSignal } from "../../runtime/interrupt";
import { repeatableFlag } from "../flags";

export const entityFileFlags = {
  folder: repeatableFlag({
    type: "string",
    description:
      "Folder, from the root of the repository, whose entity files to send (`.` for all)",
  }),
  file: repeatableFlag({
    type: "string",
    description: "Entity file, from the root of the repository, to send",
  }),
} as const;

export const ENTITY_FILE_SELECTION =
  "Run from the root of the repository. Sends the entity files each `--folder` holds, at any depth outside `node_modules` folders, and each `--file`: the files whose paths match the patterns Metabase reports, such as `collections/**/*.yaml` and `data_apps/**/data_app.yaml`, never a dotfile, as Metabase skips those. Give at least one of the two. A `--folder` that holds no entity file, a `--file` that isn't one, and an entity file that is a symbolic link or lies under one are refused.";

/** The folders and files a run names, refused when it names none. */
export function entityFileSelection(
  folders: readonly string[],
  files: readonly string[],
): EntityFileSelection {
  if (folders.includes("")) {
    throw new ConfigError(
      "--folder needs a path, from the root of the repository (`.` for all of it)",
    );
  }
  if (files.includes("")) {
    throw new ConfigError("--file needs a file, from the root of the repository");
  }
  if (folders.length === 0 && files.length === 0) {
    throw new ConfigError(
      "name the entity files to send with --folder <folder> or --file <file>, from the root of the repository",
    );
  }
  return { folders, files };
}

export interface EntityFileArchive {
  files: EntityFile[];
  archive: Uint8Array;
  patterns: SerializationEntityFilePatterns;
}

/**
 * The entity files `selection` names from the current directory, by `patterns` as Metabase reports
 * them, and their archive. `null` patterns are a server that doesn't report them. Each file's content
 * is read before the archive is made, so a change made since shows against it.
 */
export async function archiveEntityFiles(
  selection: EntityFileSelection,
  patterns: SerializationEntityFilePatterns | null,
): Promise<EntityFileArchive> {
  if (patterns === null) {
    throw new CodedConfigError(
      "server.feature-missing",
      "this Metabase doesn't report which files are entity files (the serialization-entity-files setting): it is too old for the mb serialization commands that send entity files, or not an enterprise build",
    );
  }
  const paths = await selectEntityFiles(CURRENT_DIR, selection, patterns);
  const files = await readEntityFiles(CURRENT_DIR, paths);
  return { files, archive: await archiveFiles(CURRENT_DIR, paths, interruptSignal), patterns };
}
