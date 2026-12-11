import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { join } from "node:path";

import type { Environment } from "../handoff";
import type { ChildExit } from "../stage";

const PATH_SEPARATOR = ":";

export function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

// The executable `name` in the first PATH folder that holds one, or null.
export async function findOnPath(name: string, path: string | undefined): Promise<string | null> {
  if (path === undefined) {
    return null;
  }
  for (const folder of path.split(PATH_SEPARATOR)) {
    if (folder === "") {
      continue;
    }
    const candidate = join(folder, name);
    if (await isExecutable(candidate)) {
      return candidate;
    }
  }
  return null;
}

export async function isExecutable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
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

// Runs a program to its end with its output captured, trimmed. A non-zero exit throws
// `ProcessFailure` with its stderr.
export async function captureOutput(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
): Promise<Output> {
  return execute(file, args, cwd, env, null);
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
  return (await execute(file, args, cwd, env, input)).stdout;
}

// With null `input`, stdin stays an open pipe nothing writes to, as the programs that take none
// have always had it.
async function execute(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
  input: string | null,
): Promise<Output> {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { cwd, env, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error === null) {
        resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
        return;
      }
      const said = stderr.trim();
      reject(new ProcessFailure(said === "" ? error.message.trim() : said));
    });
    if (input !== null) {
      // A program that exits without reading its stdin closes the pipe; its exit says why.
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(input);
    }
  });
}

interface Command {
  exited: Promise<ChildExit>;
  terminate(): void;
}

// `<command>` shares mb-env's terminal: its stdin, stdout and stderr, and its process group, so a
// Ctrl-C reaches it as it reaches mb-env.
export function startCommand(file: string, args: readonly string[], env: Environment): Command {
  const child = spawn(file, args, { env, stdio: "inherit" });
  const exited = new Promise<ChildExit>((resolve, reject) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
    // A command that cannot start (ENOENT, EACCES) never exits.
    child.once("error", reject);
  });
  return {
    exited,
    terminate: () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGTERM");
      }
    },
  };
}
