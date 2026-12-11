import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isFileNotFoundError, pollUntil } from "@metabase/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createEmitter, type EnvEvent } from "./events";
import { fetchJar } from "./fetch";
import { jarUrl, PINNED_JARS } from "./pins";
import { StageError } from "./stage";

const RELEASE = "1.65.9";
const JAR_URL = jarUrl(RELEASE);
const PIN = PINNED_JARS[RELEASE];
const PART = /\.part$/;

interface Fetched {
  error: unknown;
  types: Array<EnvEvent["type"]>;
  left: string[];
}

let scratch: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-fetch-test-"));
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Fetches the release from a server that answers `response`, into a cache of its own.
// `interrupt` is aborted once the download has a file in the cache, as a Ctrl-C mid-download would.
async function fetchFrom(
  name: string,
  response: Response,
  interrupt: AbortController = new AbortController(),
): Promise<Fetched> {
  vi.stubGlobal("fetch", async () => response);
  const cache = join(scratch, name);
  const types: Array<EnvEvent["type"]> = [];
  const emit = createEmitter({
    job: "fetch-test",
    now: () => new Date(),
    write: (event) => types.push(event.type),
  });
  let error: unknown = null;
  try {
    await fetchJar({ release: RELEASE, cache, signal: interrupt.signal, emit });
  } catch (caught) {
    error = caught;
  }
  return { error, types, left: await readdir(join(cache, "jars")) };
}

function stageAndMessage(error: unknown): [string, string] {
  if (!(error instanceof StageError)) {
    throw error;
  }
  return [error.stage, error.message];
}

// The partial downloads in `jars`, which does not exist until the download starts.
async function partsIn(jars: string): Promise<string[]> {
  try {
    return (await readdir(jars)).filter((file) => PART.test(file));
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return [];
    }
    throw error;
  }
}

// A body that sends a first chunk and then never ends.
function stalledBody(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("the first bytes of a jar"));
    },
  });
}

describe("fetchJar", () => {
  it("fails the fetch stage on a SHA-256 other than the pin, leaving nothing in the cache", async () => {
    const actual = createHash("sha256").update("not a jar").digest("hex");

    const { error, types, left } = await fetchFrom("mismatch", new Response("not a jar"));

    expect(stageAndMessage(error)).toEqual([
      "fetch",
      `${JAR_URL} has SHA-256 ${actual}, not the pinned ${PIN}`,
    ]);
    expect({ types, left }).toEqual({ types: ["env.fetch.start"], left: [] });
  });

  it("fails the fetch stage when the server answers other than 2xx", async () => {
    const { error, types, left } = await fetchFrom(
      "missing",
      new Response("NoSuchKey", { status: 404, statusText: "Not Found" }),
    );

    expect(stageAndMessage(error)).toEqual([
      "fetch",
      `could not fetch ${JAR_URL}: the download answered 404 Not Found`,
    ]);
    expect({ types, left }).toEqual({ types: ["env.fetch.start"], left: [] });
  });

  it("leaves no partial file when interrupted mid-download", async () => {
    const interrupt = new AbortController();
    const jars = join(scratch, "interrupted", "jars");
    const fetching = fetchFrom("interrupted", new Response(stalledBody()), interrupt);
    await pollUntil(
      () => partsIn(jars),
      (parts) => parts.length === 1,
      { intervalMs: 10, timeoutMs: 5_000 },
    );
    interrupt.abort();

    const { error, types, left } = await fetching;

    expect({ aborted: error instanceof Error && error.name, types, left }).toEqual({
      aborted: "AbortError",
      types: ["env.fetch.start"],
      left: [],
    });
  });
});
