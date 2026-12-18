import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

import { ConfigError, isFileNotFoundError } from "@metabase/client/errors";

import { CodedConfigError } from "./coded-config-error";

export interface InputSources {
  flag?: string | undefined;
  file?: string | undefined;
  positional?: string | undefined;
  required?: boolean | undefined;
}

export const DEFAULT_FLAG_NAME = "--body";

const FILE_FLAG_NAME = "--file";

export const STDIN_ARG = "-";

const SOURCE_LIST = `${DEFAULT_FLAG_NAME}, --file, stdin, or a positional argument`;

/** The value of a string flag, or `null` when it was left out or passed empty. */
export function givenValue(value: string | undefined): string | null {
  return value === undefined || value === "" ? null : value;
}

export async function readInput(sources: InputSources): Promise<string> {
  if (sources.flag) {
    return sources.flag;
  }
  if (sources.file) {
    return await readFileFlag(sources.file, FILE_FLAG_NAME);
  }

  if (!process.stdin.isTTY) {
    const piped = await readPipedStdin();
    if (piped) {
      return piped;
    }
  }

  if (sources.positional) {
    return sources.positional;
  }

  const required = sources.required ?? true;
  if (required) {
    throw new CodedConfigError(
      "usage.missing-argument",
      `input required: provide one of ${SOURCE_LIST}`,
    );
  }
  return "";
}

/** The text of the file at `path`, given as `flag`, or of stdin for `-`. */
export async function readFileFlag(path: string, flag: string): Promise<string> {
  if (path === STDIN_ARG) {
    return await drainStdin();
  }
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    throw fileReadError(path, error, flag);
  }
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

async function drainStdin(): Promise<string> {
  let data = "";
  for await (const chunk of process.stdin) {
    data += chunk;
  }
  return data;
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
    process.stdin.pause();
    process.stdin.unref();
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
