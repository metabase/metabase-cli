import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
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

// Runs a program to its end with its output captured, trimmed. A non-zero exit throws
// `ProcessFailure` with its stderr.
export async function captureOutput(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
): Promise<Output> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, env, encoding: "utf8" }, (error, stdout, stderr) => {
      if (error === null) {
        resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
        return;
      }
      const said = stderr.trim();
      reject(new ProcessFailure(said === "" ? error.message.trim() : said));
    });
  });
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
  const exited = new Promise<ChildExit>((resolve, reject) => {
    child.once("exit", (code, signal) => {
      if (escalation !== null) {
        clearTimeout(escalation);
      }
      resolve({ code, signal });
    });
    // A command that cannot start (ENOENT, EACCES) never exits.
    child.once("error", reject);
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
