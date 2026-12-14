import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { isFileNotFoundError, pollUntil } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  capture,
  findOnPath,
  isErrno,
  isExecutable,
  ProcessFailure,
  startCommand,
} from "./process";

const STOP_GRACE_MS = 200;
// Node's timers fire on whole milliseconds, so a wait measured with `performance.now()` can read a
// fraction short of the delay it waited.
const TIMER_JITTER_MS = 20;
const PROMPTLY_MS = 2_000;
// Ignores SIGTERM, as a command with cleanup of its own or a stuck one may, and says so by touching
// `$READY`, so the SIGTERM never arrives before the trap is set.
const IGNORES_SIGTERM = 'trap "" TERM; : > "$READY"; exec /bin/sleep 600';
// Starts a process of its own and waits on it, as a script that runs a server in the background
// does; the started process's pid goes to `$PIDFILE`.
const STARTS_A_DESCENDANT = '/bin/sleep 30 & echo $! > "$PIDFILE"; wait';

let scratch: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-process-test-"));
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return false;
    }
    throw error;
  }
}

async function appears(path: string): Promise<void> {
  await pollUntil(
    async () => exists(path),
    (found) => found,
    { intervalMs: 20, timeoutMs: 5_000 },
  );
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (isErrno(error, "ESRCH")) {
      return false;
    }
    throw error;
  }
}

describe("startCommand", () => {
  it("ends a command that ignores SIGTERM with SIGKILL once the grace period has passed", async () => {
    const ready = join(scratch, "ready");
    const command = startCommand(
      "/bin/sh",
      ["-c", IGNORES_SIGTERM],
      { READY: ready },
      STOP_GRACE_MS,
    );
    await appears(ready);
    const started = performance.now();

    command.terminate();
    const exit = await command.exited;
    const waited = performance.now() - started;

    expect(exit).toEqual({ code: null, signal: "SIGKILL" });
    expect(waited).toBeGreaterThanOrEqual(STOP_GRACE_MS - TIMER_JITTER_MS);
  });

  it("ends a command that stops on SIGTERM with SIGTERM", async () => {
    const command = startCommand("/bin/sleep", ["600"], {}, STOP_GRACE_MS);

    command.terminate();

    expect(await command.exited).toEqual({ code: null, signal: "SIGTERM" });
  });

  it("ends the processes the command started too", async () => {
    const pidfile = join(scratch, "descendant.pid");
    const command = startCommand(
      "/bin/sh",
      ["-c", STARTS_A_DESCENDANT],
      { PIDFILE: pidfile },
      STOP_GRACE_MS,
    );
    await appears(pidfile);
    const descendant = Number((await readFile(pidfile, "utf8")).trim());
    try {
      command.terminate();
      await command.exited;

      expect(isAlive(descendant)).toBe(false);
    } finally {
      if (isAlive(descendant)) {
        process.kill(descendant, "SIGKILL");
      }
    }
  });

  it("leaves a command that already ended alone", async () => {
    const command = startCommand("/bin/sh", ["-c", "exit 3"], {}, STOP_GRACE_MS);
    const exit = await command.exited;

    command.terminate();

    expect(exit).toEqual({ code: 3, signal: null });
  });
});

describe("capture", () => {
  it("ends a program at the interrupt, promptly, with the interrupt's reason", async () => {
    const interrupt = new AbortController();
    const reason = new Error("interrupted");
    const started = performance.now();
    setTimeout(() => interrupt.abort(reason), 100);

    const outcome = await capture(
      "/bin/sleep",
      ["30"],
      scratch,
      {},
      { signal: interrupt.signal },
    ).then(
      () => null,
      (error: unknown) => error,
    );

    expect({ outcome, prompt: performance.now() - started < PROMPTLY_MS }).toEqual({
      outcome: reason,
      prompt: true,
    });
  });

  it("ends a program that runs out of time, saying so", async () => {
    const outcome = await capture("/bin/sleep", ["30"], scratch, {}, { timeoutMs: 100 }).then(
      () => null,
      (error: unknown) => error,
    );

    expect(outcome).toBeInstanceOf(ProcessFailure);
    expect(outcome instanceof ProcessFailure ? outcome.message : null).toBe(
      "/bin/sleep did not finish within 100 ms",
    );
  });
});

describe("isExecutable", () => {
  it("takes a directory for nothing a user can run", async () => {
    expect([await isExecutable(scratch), await isExecutable("/bin/sh")]).toEqual([false, true]);
  });
});

describe("findOnPath", () => {
  it("answers an absolute path for a relative PATH folder, so running it elsewhere runs the same file", async () => {
    const bin = join(scratch, "relative-bin");
    await mkdir(bin);
    await writeFile(join(bin, "tool"), "#!/bin/sh\n");
    await chmod(join(bin, "tool"), 0o755);

    expect(await findOnPath("tool", ["", relative(process.cwd(), bin)].join(":"))).toBe(
      join(bin, "tool"),
    );
  });
});
