import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, assert, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AbortError, ConfigError } from "@metabase/client/errors";
import { CodedConfigError } from "./coded-config-error";
import { apiKeyFromStdin, type InputSources, readInput } from "./input";
import {
  attachIdlePipeToStdin,
  attachTerminalToStdin,
  pipeIntoStdin,
  restoreStdin,
} from "./stdin-mock";

type HeldSources = Omit<InputSources, "stdinHoldsApiKey">;

describe("readInput precedence", () => {
  let tempDir: string;
  let filePath: string;

  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "mb-input-"));
    filePath = join(tempDir, "body.txt");
    writeFileSync(filePath, "from-file", "utf8");
  });

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    attachTerminalToStdin();
  });

  afterEach(() => {
    restoreStdin();
  });

  it("returns the flag value when only flag is provided", async () => {
    expect(await readInput({ flag: "from-flag", stdinHoldsApiKey: false })).toBe("from-flag");
  });

  it("returns file contents when only file is provided", async () => {
    expect(await readInput({ file: filePath, stdinHoldsApiKey: false })).toBe("from-file");
  });

  it("auto-detects piped stdin when isTTY is false", async () => {
    pipeIntoStdin("from-pipe");
    expect(await readInput({ stdinHoldsApiKey: false })).toBe("from-pipe");
  });

  it("returns the positional value when only positional is provided", async () => {
    expect(await readInput({ positional: "from-positional", stdinHoldsApiKey: false })).toBe(
      "from-positional",
    );
  });

  it("flag wins over file, piped stdin, and positional", async () => {
    pipeIntoStdin("from-stdin");
    const result = await readInput({
      flag: "from-flag",
      file: filePath,
      positional: "from-positional",
      stdinHoldsApiKey: false,
    });
    expect(result).toBe("from-flag");
  });

  it("file wins over piped stdin and positional", async () => {
    pipeIntoStdin("from-stdin");
    const result = await readInput({
      file: filePath,
      positional: "from-positional",
      stdinHoldsApiKey: false,
    });
    expect(result).toBe("from-file");
  });

  it("piped stdin wins over positional", async () => {
    pipeIntoStdin("from-stdin");
    const result = await readInput({
      positional: "from-positional",
      stdinHoldsApiKey: false,
    });
    expect(result).toBe("from-stdin");
  });

  it("falls through to positional when pipe is empty", async () => {
    pipeIntoStdin("");
    const result = await readInput({
      positional: "from-positional",
      stdinHoldsApiKey: false,
    });
    expect(result).toBe("from-positional");
  });

  it("times out an idle non-TTY stdin instead of hanging, then falls through to positional", async () => {
    attachIdlePipeToStdin();
    const result = await readInput({ positional: "from-positional", stdinHoldsApiKey: false });
    expect(result).toBe("from-positional");
  });

  it("times out an idle non-TTY stdin and throws the required-input error", async () => {
    attachIdlePipeToStdin();
    const error = await readInput({ stdinHoldsApiKey: false }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConfigError);
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      "input required: provide one of --body, --file, stdin, or a positional argument",
    );
  });

  it("throws ConfigError listing all sources when required and all empty", async () => {
    const error = await readInput({ stdinHoldsApiKey: false }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConfigError);
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(
      "input required: provide one of --body, --file, stdin, or a positional argument",
    );
  });

  it("throws ConfigError with the caller's message in place of the shared one when required and all empty", async () => {
    const error = await readInput({
      missingInputMessage: "input required: pass SQL",
      stdinHoldsApiKey: false,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConfigError);
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe("input required: pass SQL");
  });

  it("returns empty string when not required and all sources are empty", async () => {
    expect(await readInput({ required: false, stdinHoldsApiKey: false })).toBe("");
  });

  it("throws ConfigError when --file path does not exist", async () => {
    const missing = join(tempDir, "does-not-exist.txt");
    const error = await readInput({ file: missing, stdinHoldsApiKey: false }).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ConfigError);
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`--file not found: ${missing}`);
  });

  it("treats --file - as stdin", async () => {
    pipeIntoStdin("from-stdin-via-dash");
    expect(await readInput({ file: "-", stdinHoldsApiKey: false })).toBe("from-stdin-via-dash");
  });

  it("--file - returns empty string when stdin is empty", async () => {
    pipeIntoStdin("");
    expect(await readInput({ file: "-", stdinHoldsApiKey: false })).toBe("");
  });
});

describe("readInput while --api-key - holds stdin", () => {
  // Named before the suite runs, so the table below can hold the path itself.
  const tempDir = join(tmpdir(), `mb-input-held-${randomUUID()}`);
  const filePath = join(tempDir, "body.txt");

  beforeAll(() => {
    mkdirSync(tempDir);
    writeFileSync(filePath, "from-file", "utf8");
  });

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    pipeIntoStdin("the-api-key");
  });

  afterEach(() => {
    restoreStdin();
  });

  async function refusal(sources: HeldSources): Promise<CodedConfigError> {
    const error = await readInput({ ...sources, stdinHoldsApiKey: true }).catch(
      (caught: unknown) => caught,
    );
    assert(error instanceof CodedConfigError, "expected CodedConfigError");
    return error;
  }

  // `/dev/stdin` opens the worker's own descriptor 0, which the stand-in does not replace.
  it.each([
    { file: undefined, case: "neither --body nor --file" },
    { file: "-", case: "--file -" },
    { file: "/dev/stdin", case: "--file /dev/stdin, a path that opens stdin" },
  ])("refuses $case rather than reading the key as the body", async ({ file }) => {
    const error = await refusal({ flag: undefined, file });

    expect(error.code).toBe("usage.conflicting-flags");
    expect(error.message).toBe(
      "stdin is already used by --api-key -; pass the body with --body or --file",
    );
  });

  it("refuses --file naming a link to /dev/stdin", async () => {
    const link = join(tempDir, "stdin-link");
    symlinkSync("/dev/stdin", link);

    const error = await refusal({ flag: undefined, file: link });

    expect(error.code).toBe("usage.conflicting-flags");
    expect(error.message).toBe(
      "stdin is already used by --api-key -; pass the body with --body or --file",
    );
  });

  it("names --file and a positional argument for a command that takes those", async () => {
    const error = await refusal({ file: undefined, positional: undefined });

    expect(error.code).toBe("usage.conflicting-flags");
    expect(error.message).toBe(
      "stdin is already used by --api-key -; pass the body with --file or a positional argument",
    );
  });

  it("keeps the not-found message for a missing --file path", async () => {
    const missing = join(tempDir, "does-not-exist.txt");
    const error = await readInput({ file: missing, stdinHoldsApiKey: true }).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ConfigError);
    assert(error instanceof ConfigError, "expected ConfigError");
    expect(error.message).toBe(`--file not found: ${missing}`);
  });

  it.each([
    { source: "--body", sources: { flag: "from-flag", file: undefined }, read: "from-flag" },
    { source: "a --file path", sources: { flag: undefined, file: filePath }, read: "from-file" },
    {
      source: "a positional argument rather than the piped key",
      sources: { file: undefined, positional: "from-positional" },
      read: "from-positional",
    },
  ])("reads $source", async ({ sources, read }) => {
    expect(await readInput({ ...sources, stdinHoldsApiKey: true })).toBe(read);
  });
});

describe("readInput while --api-key - meets a terminal", () => {
  beforeEach(() => {
    attachTerminalToStdin();
  });

  afterEach(() => {
    restoreStdin();
  });

  it("refuses on the key, not on stdin holding it, when no body source is given", async () => {
    const error = await readInput({
      flag: undefined,
      file: undefined,
      stdinHoldsApiKey: true,
    }).catch((caught: unknown) => caught);

    assert(error instanceof CodedConfigError, "expected CodedConfigError");
    expect(error.code).toBe("usage.missing-argument");
    expect(error.message).toBe(
      "--api-key - reads the key from piped stdin, but stdin is a terminal; pipe the key in",
    );
  });
});

describe("apiKeyFromStdin on a pipe that sends nothing", () => {
  beforeEach(() => {
    attachIdlePipeToStdin();
  });

  afterEach(() => {
    restoreStdin();
  });

  it("ends the read with the abort's reason when the signal aborts", async () => {
    const controller = new AbortController();
    const read = apiKeyFromStdin(controller.signal).catch((caught: unknown) => caught);
    controller.abort(new AbortError("interrupted"));

    const error = await read;
    assert(error instanceof AbortError, "expected AbortError");
    expect(error.message).toBe("interrupted");
  });
});
