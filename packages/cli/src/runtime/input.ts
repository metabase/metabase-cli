import { type BigIntStats, fstatSync } from "node:fs";
import { open, readFile, stat } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";
import { untilAborted } from "@metabase/client/signal";

import { CodedConfigError } from "./coded-config-error";
import { interruptSignal } from "./interrupt";

export interface InputSources {
  flag?: string | undefined;
  file?: string | undefined;
  positional?: string | undefined;
  required?: boolean | undefined;
  missingInputMessage?: string | undefined;
  // `--api-key -` reads the key from stdin, so the input must come from another source.
  stdinHoldsApiKey: boolean;
}

export const DEFAULT_FLAG_NAME = "--body";

const FILE_FLAG_NAME = "--file";

export const STDIN_ARG = "-";

/** Whether `--api-key` asks for the key on stdin, which then holds no body. */
export function apiKeyReadsStdin(flag: string | undefined): boolean {
  return flag === STDIN_ARG;
}

const STDIN_FD = 0;

const SOURCE_LIST = `${DEFAULT_FLAG_NAME}, --file, stdin, or a positional argument`;

/** The value of a string flag, or `null` when it was left out or passed empty. */
export function givenValue(value: string | undefined): string | null {
  return value === undefined || value === "" ? null : value;
}

export async function readInput(sources: InputSources): Promise<string> {
  if (sources.flag) {
    return sources.flag;
  }
  if (sources.stdinHoldsApiKey && sources.file === STDIN_ARG) {
    throw bodyStdinHeldError(sources);
  }
  if (sources.file) {
    return await readFileSource(sources.file, sources);
  }

  if (!process.stdin.isTTY && !sources.stdinHoldsApiKey) {
    const piped = await readPipedStdin();
    if (piped) {
      return piped;
    }
  }

  if (sources.positional) {
    return sources.positional;
  }

  const required = sources.required ?? true;
  if (required && sources.stdinHoldsApiKey) {
    throw bodyStdinHeldError(sources);
  }
  if (required) {
    throw new CodedConfigError(
      "usage.missing-argument",
      sources.missingInputMessage ?? `input required: provide one of ${SOURCE_LIST}`,
    );
  }
  return "";
}

// A caller names every source its command takes, even unset, so the refusal names only those.
function bodyStdinHeldError(sources: InputSources): CodedConfigError {
  const offered = [
    "flag" in sources ? DEFAULT_FLAG_NAME : null,
    "file" in sources ? "--file" : null,
    "positional" in sources ? "a positional argument" : null,
  ].filter((source) => source !== null);
  return stdinHeldError(`the body with ${offered.join(" or ")}`);
}

/**
 * The refusal of an input on stdin while `--api-key -` reads the key from there, ending in `remedy`,
 * what to pass instead (`the CSV with --file <path>`).
 */
export function stdinHeldError(remedy: string): CodedConfigError {
  // At a terminal stdin holds no key, so the key is the first thing to fix.
  if (process.stdin.isTTY) {
    return stdinIsTerminalError(PIPE_THE_KEY_IN);
  }
  return new CodedConfigError(
    "usage.conflicting-flags",
    `stdin is already used by --api-key -; pass ${remedy}`,
  );
}

const PIPE_THE_KEY_IN = "pipe the key in";

// `--api-key -` found no key on stdin. Distinct from other config errors so a caller that reports
// a missing credential as its own outcome, such as `ci run`, reports this one the same way.
export class NoKeyOnStdinError extends CodedConfigError {
  constructor(message: string) {
    super("usage.missing-argument", message);
  }
}

function stdinIsTerminalError(advice: string): NoKeyOnStdinError {
  return new NoKeyOnStdinError(
    `--api-key - reads the key from piped stdin, but stdin is a terminal; ${advice}`,
  );
}

/**
 * The API key piped on stdin for `--api-key -`, trimmed. When stdin is a terminal, the refusal ends
 * in `terminalAdvice`. An abort of `signal` ends the read with its reason.
 */
export async function apiKeyFromStdin(
  signal: AbortSignal,
  terminalAdvice: string = PIPE_THE_KEY_IN,
): Promise<string> {
  if (process.stdin.isTTY) {
    throw stdinIsTerminalError(terminalAdvice);
  }
  const piped = (await drainStdin(signal)).trim();
  if (piped === "") {
    throw new NoKeyOnStdinError("--api-key - read nothing from stdin; pipe the API key in");
  }
  return piped;
}

async function readFileSource(path: string, sources: InputSources): Promise<string> {
  if (!sources.stdinHoldsApiKey) {
    return await readFileFlag(path, FILE_FLAG_NAME, false);
  }
  const bytes = await readFileApartFromStdin(path, bodyStdinHeldError(sources));
  return bytes.toString("utf8");
}

/**
 * The text of the file at `path`, given as `flag`, or of stdin for `-`. Under `--api-key -` stdin
 * holds the key, so `-` and a path that opens stdin are refused.
 */
export async function readFileFlag(
  path: string,
  flag: string,
  stdinHoldsApiKey: boolean,
): Promise<string> {
  if (stdinHoldsApiKey) {
    const refusal = stdinHeldError(`a file with ${flag} <path>`);
    const bytes = await readFileApartFromStdin(path, refusal, flag);
    return bytes.toString("utf8");
  }
  if (path === STDIN_ARG) {
    return await drainStdin(interruptSignal);
  }
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    throw fileReadError(path, error, flag);
  }
}

/**
 * The bytes at `path`, given as `flag`, or `refusal` thrown when the path opens this process's own
 * stdin.
 */
export async function readFileApartFromStdin(
  path: string,
  refusal: CodedConfigError,
  flag = FILE_FLAG_NAME,
): Promise<Buffer> {
  const bytes = await readUnlessStdin(path).catch((error: unknown) => {
    throw fileReadError(path, error, flag);
  });
  if (bytes === null) {
    throw refusal;
  }
  return bytes;
}

// `/dev/stdin`, `/dev/fd/0` and links to them open descriptor 0 again, so they would read the key as
// the file. Linux's `stat` follows them to stdin's own file, but its `open` refuses a socket there;
// macOS's `stat` stops at a devfs node, but its `open` duplicates the descriptor without reading it.
// `null` for such a path leaves the refusal to the caller, outside the catch that rewrites a read's
// own errors as `<flag> cannot be read`.
async function readUnlessStdin(path: string): Promise<Buffer | null> {
  if (path === STDIN_ARG) {
    return null;
  }
  const stdin = fstatSync(STDIN_FD, { bigint: true });
  if (isSameFile(await stat(path, { bigint: true }), stdin)) {
    return null;
  }
  const handle = await open(path);
  try {
    if (isSameFile(await handle.stat({ bigint: true }), stdin)) {
      return null;
    }
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

function isSameFile(left: BigIntStats, right: BigIntStats): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

// A file flag the OS cannot read, missing, a directory or unreadable, is the caller's path to fix.
export function fileReadError(path: string, error: unknown, flag = FILE_FLAG_NAME): unknown {
  if (isFileNotFoundError(error)) {
    return new ConfigError(`${flag} not found: ${path}`);
  }
  if (isSystemError(error)) {
    return new ConfigError(`${flag} cannot be read: ${path} (${error.message})`);
  }
  return error;
}

interface SystemError extends Error {
  code: string;
}

export function isSystemError(error: unknown): error is SystemError {
  return error instanceof Error && "code" in error && typeof error.code === "string";
}

// An abort leaves the read pending, so stdin is released, or a pipe that never closes would hold
// the process open after the CLI reports the interrupt.
async function drainStdin(signal: AbortSignal): Promise<string> {
  try {
    return await untilAborted(readAllStdin(), signal);
  } catch (error) {
    if (signal.aborted) {
      releaseStdin();
    }
    throw error;
  }
}

async function readAllStdin(): Promise<string> {
  let data = "";
  for await (const chunk of process.stdin) {
    data += chunk;
  }
  return data;
}

function releaseStdin(): void {
  process.stdin.pause();
  process.stdin.unref();
}

export const STDIN_FIRST_CHUNK_TIMEOUT_MS = 500;
const STDIN_IDLE = Symbol("stdin-idle");

// A non-TTY stdin we were never asked to read may be an inherited pipe that holds
// the fd open without ever sending data or EOF — draining it blocks forever. So we
// race only the first chunk against a deadline: nothing in time means release stdin
// and report no input; once a chunk arrives we drain in full, so a large or slow
// body is never truncated. Explicit stdin (`--file -`) skips this and blocks — there
// the caller has promised data.
async function readPipedStdin(): Promise<string | null> {
  const iterator = process.stdin[Symbol.asyncIterator]();
  const controller = new AbortController();
  const idle = delay(STDIN_FIRST_CHUNK_TIMEOUT_MS, STDIN_IDLE, {
    signal: controller.signal,
  }).catch(() => STDIN_IDLE);

  const first = await Promise.race([iterator.next(), idle]);
  if (typeof first === "symbol") {
    releaseStdin();
    return null;
  }
  controller.abort();

  let data = "";
  let chunk = first;
  while (chunk.done !== true) {
    data += chunk.value;
    chunk = await iterator.next();
  }
  return data;
}
