import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { createEmitter, type EnvEvent } from "./events";
import { fetchJar } from "./fetch";
import { StageError } from "./stage";

const URL_1659 = "https://downloads.metabase.com/enterprise/v1.65.9/metabase.jar";
const PIN_1659 = "c5007e1deb4aff6d7815b30653043d1a0ca2c07f9967b426ecfd3e525233b69e";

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

// Fetches 1.65.9 from a server that answers `response`, into a cache of its own.
async function fetchFrom(name: string, response: Response): Promise<Fetched> {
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
    await fetchJar({ release: "1.65.9", cache, signal: new AbortController().signal, emit });
  } catch (caught) {
    error = caught;
  }
  return { error, types, left: await readdir(join(cache, "jars")) };
}

describe("fetchJar", () => {
  it("fails the fetch stage on a SHA-256 other than the pin, leaving nothing in the cache", async () => {
    const actual = createHash("sha256").update("not a jar").digest("hex");

    const { error, types, left } = await fetchFrom("mismatch", new Response("not a jar"));

    expect(error).toBeInstanceOf(StageError);
    expect(error instanceof StageError && [error.stage, error.message]).toEqual([
      "fetch",
      `${URL_1659} has SHA-256 ${actual}, not the pinned ${PIN_1659}`,
    ]);
    expect({ types, left }).toEqual({ types: ["env.fetch.start"], left: [] });
  });

  it("fails the fetch stage when the server answers other than 2xx", async () => {
    const { error, left } = await fetchFrom(
      "missing",
      new Response("NoSuchKey", { status: 404, statusText: "Not Found" }),
    );

    expect(error).toBeInstanceOf(StageError);
    expect(error instanceof StageError && error.stage).toBe("fetch");
    expect(error instanceof StageError && error.message).toContain(`could not fetch ${URL_1659}: `);
    expect(left).toEqual([]);
  });
});
