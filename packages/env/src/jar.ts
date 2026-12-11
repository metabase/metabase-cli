import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";

import { isFileNotFoundError } from "@metabase/client";

import { cachedJar, PINNED_JARS, type Release } from "./pins";
import { isErrno } from "./runtime/process";
import { StageError } from "./stage";

// `--jar <path> --sha256 <hex>`.
export interface JarFile {
  kind: "file";
  path: string;
  sha256: string;
}

// `--metabase <release>`: the pinned jar in the cache.
export interface PinnedJar {
  kind: "release";
  release: Release;
}

export type JarChoice = JarFile | PinnedJar;

// A file's SHA-256, or null when there is no file at `path`. Hashing a jar takes seconds.
export async function fileSha256(path: string): Promise<string | null> {
  const hash = createHash("sha256");
  try {
    await pipeline(createReadStream(path), hash);
  } catch (error) {
    if (isFileNotFoundError(error) || isErrno(error, "EISDIR")) {
      return null;
    }
    throw error;
  }
  return hash.digest("hex");
}

// The path of the jar `choice` names, once its SHA-256 is the one it must have.
export async function checkJar(choice: JarChoice, cwd: string, cache: string): Promise<string> {
  if (choice.kind === "file") {
    const path = resolve(cwd, choice.path);
    const actual = await fileSha256(path);
    if (actual === null) {
      throw new StageError("check", `no jar at ${path}`);
    }
    if (actual !== choice.sha256) {
      throw new StageError("check", `${path} has SHA-256 ${actual}, not ${choice.sha256}`);
    }
    return path;
  }
  const path = cachedJar(cache, choice.release);
  const pinned = PINNED_JARS[choice.release];
  const actual = await fileSha256(path);
  const fetchCommand = `mb-env fetch --metabase ${choice.release}`;
  if (actual === null) {
    throw new StageError(
      "check",
      `${choice.release} is not in the cache at ${path}: run ${fetchCommand}`,
    );
  }
  if (actual !== pinned) {
    throw new StageError(
      "check",
      `${path} has SHA-256 ${actual}, not ${pinned}: run ${fetchCommand}`,
    );
  }
  return path;
}
