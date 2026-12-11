import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { isFileNotFoundError, pollUntil } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findOnPath, isExecutable, startCommand } from "./process";

const STOP_GRACE_MS = 200;
// Ignores SIGTERM, as a command with cleanup of its own or a stuck one may, and says so by touching
// `$READY`, so the SIGTERM never arrives before the trap is set.
const IGNORES_SIGTERM = 'trap "" TERM; : > "$READY"; exec /bin/sleep 600';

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

describe("startCommand", () => {
  it("ends a command that ignores SIGTERM with SIGKILL once the grace period has passed", async () => {
    const ready = join(scratch, "ready");
    const command = startCommand(
      "/bin/sh",
      ["-c", IGNORES_SIGTERM],
      { READY: ready },
      STOP_GRACE_MS,
    );
    await pollUntil(
      async () => exists(ready),
      (found) => found,
      { intervalMs: 20, timeoutMs: 5_000 },
    );
    const started = performance.now();

    command.terminate();
    const exit = await command.exited;

    expect({ exit, killedAfterGrace: performance.now() - started >= STOP_GRACE_MS }).toEqual({
      exit: { code: null, signal: "SIGKILL" },
      killedAfterGrace: true,
    });
  });

  it("ends a command that stops on SIGTERM with SIGTERM", async () => {
    const command = startCommand("/bin/sleep", ["600"], {}, STOP_GRACE_MS);

    command.terminate();

    expect(await command.exited).toEqual({ code: null, signal: "SIGTERM" });
  });

  it("leaves a command that already ended alone", async () => {
    const command = startCommand("/bin/sh", ["-c", "exit 3"], {}, STOP_GRACE_MS);
    const exit = await command.exited;

    command.terminate();

    expect(exit).toEqual({ code: 3, signal: null });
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
