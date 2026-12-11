import { readFile, rename, rm, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import { z } from "zod";

import type { HttpServiceFile } from "@metabase/client/domain/http-service";
import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";

import { writeProjectFile } from "./data-app-project";
import { parseYaml } from "./yaml";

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
