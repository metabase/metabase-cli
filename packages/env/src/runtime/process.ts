import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { join } from "node:path";

import { pollUntil, TimeoutError } from "@metabase/client";

import type { Environment } from "../handoff";
import type { ChildExit } from "../stage";

const PATH_SEPARATOR = ":";
const NUL = "\0";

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

// What may cut a program short: the run's interrupt, or a time limit for one that must not hold
// mb-env up, as a cleanup run after the interrupt must not.
export interface CaptureLimits {
  signal?: AbortSignal;
  timeoutMs?: number;
}

const GROUP_POLL_MS = 100;
// execFile's default of 1 MiB is too little for `git ls-files` on a repository of many files.
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

// Runs a program to its end with its output captured as it came. A non-zero exit throws
// `ProcessFailure` with its stderr; an interrupt throws its reason, and a program out of time is
// killed and throws `ProcessFailure`.
async function execute(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
  limits: CaptureLimits,
): Promise<Output> {
  const { signal, timeoutMs } = limits;
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { cwd, env, encoding: "utf8", signal, timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ stdout, stderr });
          return;
        }
        if (signal?.aborted === true) {
          reject(signal.reason);
          return;
        }
        if (timeoutMs !== undefined && error.killed === true) {
          reject(new ProcessFailure(`${file} did not finish within ${String(timeoutMs)} ms`));
          return;
        }
        const said = stderr.trim();
        reject(new ProcessFailure(said === "" ? error.message.trim() : said));
      },
    );
  });
}

// Runs a program to its end with its output captured, trimmed.
export async function captureOutput(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
  limits: CaptureLimits,
): Promise<Output> {
  const { stdout, stderr } = await execute(file, args, cwd, env, limits);
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

// The stdout of a program whose output is a NUL-separated list, untrimmed: its first entry may begin
// with a space.
export async function captureList(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
  limits: CaptureLimits,
): Promise<string[]> {
  const { stdout } = await execute(file, args, cwd, env, limits);
  return stdout.split(NUL).filter((entry) => entry !== "");
}

// `captureOutput`'s stdout.
export async function capture(
  file: string,
  args: readonly string[],
  cwd: string,
  env: Environment,
  limits: CaptureLimits,
): Promise<string> {
  return (await captureOutput(file, args, cwd, env, limits)).stdout;
}

// Signals every process of the group `pid` leads. A group already gone is left be: macOS answers
// EPERM for one whose processes have all exited but are not reaped yet.
export function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    if (isErrno(error, "ESRCH") || isErrno(error, "EPERM")) {
      return false;
    }
    throw error;
  }
}

// Whether the group `pid` leads empties within `withinMs`.
async function groupGone(pid: number, withinMs: number): Promise<boolean> {
  try {
    await pollUntil(
      async () => signalGroup(pid, 0),
      (alive) => !alive,
      { intervalMs: GROUP_POLL_MS, timeoutMs: withinMs },
    );
    return true;
  } catch (error) {
    if (error instanceof TimeoutError) {
      return false;
    }
    throw error;
  }
}

interface Command {
  // Once the command has ended, and, when it was stopped, every process it started too.
  exited: Promise<ChildExit>;
  // SIGTERM to the command's process group, then SIGKILL to what is left of it once `stopGraceMs`
  // has passed, so neither a command that ignores SIGTERM nor one it started outlives the run.
  terminate(): void;
}

// `<command>` shares mb-env's stdin, stdout and stderr, in a process group of its own so its stop
// reaches every process it started. A Ctrl-C reaches it through mb-env, as that stop.
export function startCommand(
  file: string,
  args: readonly string[],
  env: Environment,
  stopGraceMs: number,
): Command {
  const child = spawn(file, args, { env, stdio: "inherit", detached: true });
  const leaderExit = new Promise<ChildExit>((resolve, reject) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
    // A command that cannot start (ENOENT, EACCES) never exits.
    child.once("error", reject);
  });
  let stopping: Promise<void> | null = null;
  const exited = leaderExit.then(async (exit) => {
    if (stopping !== null) {
      await stopping;
    }
    return exit;
  });
  return {
    exited,
    terminate: () => {
      const { pid } = child;
      if (pid === undefined || stopping !== null || !signalGroup(pid, "SIGTERM")) {
        return;
      }
      stopping = groupGone(pid, stopGraceMs).then((gone) => {
        if (!gone) {
          signalGroup(pid, "SIGKILL");
        }
      });
    },
  };
}
