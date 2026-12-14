import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { openDownload } from "@metabase/client";

import type { Emit } from "./events";
import { fileSha256 } from "./jar";
import { cachedJar, jarUrl, PINNED_JARS, type Release } from "./pins";
import { inStage, StageError } from "./stage";

const PART_SUFFIX_BYTES = 4;
const JAR_FILE_MODE = 0o644;

export interface FetchContext {
  release: Release;
  cache: string;
  signal: AbortSignal;
  emit: Emit;
}

// Puts the release's pinned jar in the cache. The download goes to a file of its own beside the
// jar and takes the jar's name only once its SHA-256 is the pinned one, so the cache never holds a
// partial or a wrong jar, and two fetches at once each rename a whole one.
export async function fetchJar({ release, cache, signal, emit }: FetchContext): Promise<void> {
  const path = cachedJar(cache, release);
  const pinned = PINNED_JARS[release];
  const url = jarUrl(release);
  await inStage("fetch", `could not fetch ${url}`, signal, async () => {
    if ((await fileSha256(path, signal)) === pinned) {
      // An interrupt during the check stops the fetch, which then says nothing it found.
      signal.throwIfAborted();
      emit({ type: "env.fetched", release, path, sha256: pinned, downloaded: false });
      return;
    }
    emit({ type: "env.fetch.start", release, url, path });
    await mkdir(dirname(path), { recursive: true });
    const part = `${path}.${randomBytes(PART_SUFFIX_BYTES).toString("hex")}.part`;
    try {
      const actual = await download(url, part, signal);
      if (actual !== pinned) {
        throw new StageError("fetch", `${url} has SHA-256 ${actual}, not the pinned ${pinned}`);
      }
      await rename(part, path);
    } finally {
      await rm(part, { force: true });
    }
    emit({ type: "env.fetched", release, path, sha256: pinned, downloaded: true });
  });
}

// Downloads `url` into `file`, which must not exist yet, and answers the SHA-256 of what it wrote.
async function download(url: string, file: string, signal: AbortSignal): Promise<string> {
  const body = await openDownload(url, { signal });
  const hash = createHash("sha256");
  await pipeline(
    Readable.fromWeb(body),
    async function* (chunks: AsyncIterable<Buffer>) {
      for await (const chunk of chunks) {
        hash.update(chunk);
        yield chunk;
      }
    },
    createWriteStream(file, { flags: "wx", mode: JAR_FILE_MODE }),
    { signal },
  );
  return hash.digest("hex");
}
