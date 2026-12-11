import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { resolve } from "node:path";

import type { Environment } from "../handoff";
import type { ChildExit } from "../stage";

const PATH_SEPARATOR = ":";
const NUL = "\0";

export function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

// The executable `name` in the first PATH folder that holds one, as an absolute path, or null. A
// relative folder is resolved against mb-env's working directory, where it was checked, so running
// the answer from any other directory runs the same file.
export async function findOnPath(name: string, path: string | undefined): Promise<string | null> {
  if (path === undefined) {
    return null;
  }
  for (const folder of path.split(PATH_SEPARATOR)) {
    if (folder === "") {
      continue;
    }
    const candidate = resolve(folder, name);
    if (await isExecutable(candidate)) {
      return candidate;
    }
  }
  return null;
}

// A file the user may run: a directory passes `access(X_OK)` too, and runs nothing.
export async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return (await stat(path)).isFile();
  } catch (error) {
    if (isErrno(error, "ENOENT") || isErrno(error, "EACCES") || isErrno(error, "ENOTDIR")) {
      return false;
    }
    throw error;
  }
}

export class ProcessFailure extends Error {}

interface Output {
  stdout: string;
  stderr: string;
}

// execFile's default of 1 MiB is too little for `git ls-files` on a repository of many files.
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

// Runs a program to its end with its output captured as it came. A non-zero exit throws
// `ProcessFailure` with its stderr. With null `input`, stdin stays an open pipe nothing writes to,
// as the programs that take none have always had it.
async function execute(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
  input: string | null,
): Promise<Output> {
  return new Promise((settle, fail) => {
    const child = execFile(
      file,
      args,
      { cwd, env, encoding: "utf8", maxBuffer: MAX_OUTPUT_BYTES },
      (error, stdout, stderr) => {
        if (error === null) {
          settle({ stdout, stderr });
          return;
        }
        const said = stderr.trim();
        fail(new ProcessFailure(said === "" ? error.message.trim() : said));
      },
    );
    if (input !== null) {
      // A program that exits without reading its stdin closes the pipe; its exit says why.
      child.stdin?.on("error", (error) => {
        if (!isErrno(error, "EPIPE")) {
          throw error;
        }
      });
      child.stdin?.end(input);
    }
  });
}

// Runs a program to its end with its output captured, trimmed.
export async function captureOutput(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
): Promise<Output> {
  const { stdout, stderr } = await execute(file, args, cwd, env, null);
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

// The stdout of a program whose output is a NUL-separated list, untrimmed: its first entry may begin
// with a space.
export async function captureList(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
): Promise<string[]> {
  return (await execute(file, args, cwd, env, null)).stdout
    .split(NUL)
    .filter((entry) => entry !== "");
}

// `captureOutput`'s stdout.
export async function capture(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
): Promise<string> {
  return (await captureOutput(file, args, cwd, env)).stdout;
}

// `capture`, with `input` written to the program's stdin and stdin closed: a secret goes through
// the pipe, never the program's arguments.
export async function captureFed(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
  input: string,
): Promise<string> {
  return (await execute(file, args, cwd, env, input)).stdout.trim();
}

interface Command {
  exited: Promise<ChildExit>;
  // SIGTERM, then SIGKILL once `stopGraceMs` has passed, so a command that ignores SIGTERM still
  // ends and mb-env still cleans up.
  terminate(): void;
}

// `<command>` shares mb-env's terminal: its stdin, stdout and stderr, and its process group, so a
// Ctrl-C reaches it as it reaches mb-env.
export function startCommand(
  file: string,
  args: readonly string[],
  env: Environment,
  stopGraceMs: number,
): Command {
  const child = spawn(file, args, { env, stdio: "inherit" });
  let escalation: NodeJS.Timeout | null = null;
  const exited = new Promise<ChildExit>((settle, fail) => {
    child.once("exit", (code, signal) => {
      if (escalation !== null) {
        clearTimeout(escalation);
      }
      settle({ code, signal });
    });
    // A command that cannot start (ENOENT, EACCES) never exits.
    child.once("error", fail);
  });
  const running = (): boolean => child.exitCode === null && child.signalCode === null;
  return {
    exited,
    terminate: () => {
      if (!running() || escalation !== null) {
        return;
      }
      child.kill("SIGTERM");
      escalation = setTimeout(() => {
        if (running()) {
          child.kill("SIGKILL");
        }
      }, stopGraceMs);
    },
  };
}
