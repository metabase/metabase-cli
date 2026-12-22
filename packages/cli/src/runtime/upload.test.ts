import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, assert, describe, expect, it } from "vitest";

import { ConfigError } from "@metabase/client/errors";

import { CodedConfigError } from "./coded-config-error";
import { readCsvFile } from "./upload";

describe("readCsvFile", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function tempFile(name: string, content: string | Uint8Array): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "mb-upload-"));
    dirs.push(dir);
    const path = join(dir, name);
    await writeFile(path, content);
    return path;
  }

  it("reads the raw bytes and derives the filename from the path", async () => {
    const path = await tempFile("people.csv", "id,name\n1,alice\n");
    const file = await readCsvFile(path, false);
    expect({ filename: file.filename, text: Buffer.from(file.bytes).toString("utf8") }).toEqual({
      filename: "people.csv",
      text: "id,name\n1,alice\n",
    });
  });

  it("refuses a blank path before reading", async () => {
    await expect(readCsvFile("   ", false)).rejects.toThrow(
      new ConfigError("provide the CSV file to upload with --file <path>"),
    );
  });

  it("maps a missing file to a ConfigError", async () => {
    const path = join(tmpdir(), "mb-upload-does-not-exist.csv");
    await expect(readCsvFile(path, false)).rejects.toThrow(ConfigError);
    await expect(readCsvFile(path, false)).rejects.toThrow(`--file not found: ${path}`);
  });

  describe("while stdin holds the API key", () => {
    const stdinHoldsApiKey = true;

    // `/dev/stdin` opens the worker's own descriptor 0.
    it("refuses /dev/stdin, a path that opens stdin", async () => {
      const error = await readCsvFile("/dev/stdin", stdinHoldsApiKey).catch(
        (caught: unknown) => caught,
      );

      assert(error instanceof CodedConfigError, "expected CodedConfigError");
      expect(error.code).toBe("usage.conflicting-flags");
      expect(error.message).toBe(
        "stdin is already used by --api-key -; pass the CSV with --file <path>",
      );
    });

    it("reads the raw bytes of a file", async () => {
      const bytes = Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0x2c, 0xe9, 0x0a]);
      const path = await tempFile("latin.csv", bytes);

      expect(await readCsvFile(path, stdinHoldsApiKey)).toEqual({ filename: "latin.csv", bytes });
    });
  });
});
