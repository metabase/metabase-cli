import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isFileNotFoundError, pollUntil } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_BOOT_TIMEOUT_MS } from "./args";
import { createEmitter, type EnvEvent } from "./events";
import { run } from "./run";
import { isErrno } from "./runtime/process";
import { StageError } from "./stage";

// A fake `java` stands in for Metabase: the relay runs it in the JVM's place, with the JVM's
// arguments and its options on stdin, and its output becomes the log.
const NEVER_BINDS = "exec /bin/sleep 600";
const EXITS_AT_ONCE = 'echo "Unable to locate a Java Runtime."\nexit 1';
const BOOT_TIMEOUT_MS = 1_500;
const GONE_WITHIN_MS = 10_000;
// Answers healthy, then reports a setup already done, as a Metabase someone set up first would.
const SET_UP_ALREADY = `
import { createServer } from "node:http";
const answer = (response, body) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};
const server = createServer((request, response) => {
  if (request.url === "/api/health") {
    return answer(response, { status: "ok" });
  }
  if (request.url.startsWith("/api/session/properties")) {
    return answer(response, {
      version: { tag: "v1.66.0" },
      "has-user-setup": true,
      "setup-token": null,
      "mcp-enabled?": false,
      "ai-features-enabled?": false,
    });
  }
  response.writeHead(404);
  response.end();
});
server.listen(0, "127.0.0.1", () => {
  console.log("Started oejs.ServerConnector@1{HTTP/1.1, (http/1.1)}{127.0.0.1:" + server.address().port + "}");
});
`;

interface StartedJvm {
  pid: number;
  runFolder: string;
}

interface Outcome {
  error: unknown;
  started: StartedJvm;
}

interface StageFailure {
  stage: string;
  message: string;
}

interface Left {
  jvmAlive: boolean;
  runFolderLeft: boolean;
}

let scratch: string;
let jar: string;
let jarSha256: string;

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-run-test-"));
  jar = join(scratch, "metabase.jar");
  await writeFile(jar, "not a jar");
  jarSha256 = createHash("sha256").update("not a jar").digest("hex");
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

async function javaHome(name: string, script: string): Promise<string> {
  const home = join(scratch, name);
  await mkdir(join(home, "bin"), { recursive: true });
  await writeFile(join(home, "bin", "java"), `#!/bin/sh\n${script}\n`);
  await chmod(join(home, "bin", "java"), 0o755);
  return home;
}

function startedJvm(events: readonly EnvEvent[]): StartedJvm {
  for (const event of events) {
    if (event.type === "env.jvm.start") {
      return { pid: event.pid, runFolder: event.run_dir };
    }
  }
  throw new Error(`run named no JVM:\n${JSON.stringify(events)}`);
}

// Runs `true` against the fake `java`, and answers how the run failed. `interruptOnStart` is
// aborted as soon as the JVM is started, as a Ctrl-C during the boot would.
async function failedRun(
  home: string,
  bootTimeoutMs: number,
  interruptOnStart: AbortController | null = null,
): Promise<Outcome> {
  const interrupt = interruptOnStart ?? new AbortController();
  const events: EnvEvent[] = [];
  const emit = createEmitter({
    job: "run-test",
    now: () => new Date(),
    write: (event) => {
      events.push(event);
      if (interruptOnStart !== null && event.type === "env.jvm.start") {
        interruptOnStart.abort();
      }
    },
  });
  try {
    await run({
      options: {
        jar: { kind: "file", path: jar, sha256: jarSha256 },
        contentRef: null,
        bootTimeoutMs,
        command: "true",
        commandArgs: [],
      },
      cwd: scratch,
      env: { JAVA_HOME: home },
      cache: join(scratch, "cache"),
      signal: interrupt.signal,
      emit,
    });
  } catch (error) {
    return { error, started: startedJvm(events) };
  }
  throw new Error(`the run succeeded:\n${JSON.stringify(events)}`);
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

async function left({ pid, runFolder }: StartedJvm): Promise<Left> {
  return pollUntil(
    async () => ({ jvmAlive: isAlive(pid), runFolderLeft: await exists(runFolder) }),
    (state) => !state.jvmAlive && !state.runFolderLeft,
    { intervalMs: 100, timeoutMs: GONE_WITHIN_MS },
  );
}

function stageAndMessage(error: unknown): StageFailure {
  if (!(error instanceof StageError)) {
    throw error;
  }
  return { stage: error.stage, message: error.message };
}

describe("run against a JVM that never becomes healthy", () => {
  it("fails the Metabase stage at --boot-timeout and leaves no JVM and no run folder", async () => {
    const { error, started } = await failedRun(
      await javaHome("never-binds", NEVER_BINDS),
      BOOT_TIMEOUT_MS,
    );

    expect(stageAndMessage(error)).toEqual({
      stage: "metabase",
      message: "Metabase was not healthy within 1.5s\nMetabase's log ends:\n",
    });
    expect(await left(started)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("fails the Metabase stage with the log's last words when the JVM exits", async () => {
    const { error, started } = await failedRun(
      await javaHome("exits-at-once", EXITS_AT_ONCE),
      DEFAULT_BOOT_TIMEOUT_MS,
    );

    expect(stageAndMessage(error)).toEqual({
      stage: "metabase",
      message:
        "Metabase exited 1 before it was healthy\nMetabase's log ends:\nUnable to locate a Java Runtime.\n",
    });
    expect(await left(started)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("stops the JVM and deletes the run folder on an interrupt", async () => {
    const interrupt = new AbortController();
    const { started } = await failedRun(
      await javaHome("interrupted", NEVER_BINDS),
      DEFAULT_BOOT_TIMEOUT_MS,
      interrupt,
    );

    expect({ aborted: interrupt.signal.aborted, ...(await left(started)) }).toEqual({
      aborted: true,
      jvmAlive: false,
      runFolderLeft: false,
    });
  });
});

describe("run against a Metabase set up already", () => {
  it("fails the setup stage, naming why", async () => {
    const script = join(scratch, "set-up-already.mjs");
    await writeFile(script, SET_UP_ALREADY);
    const { error, started } = await failedRun(
      await javaHome("set-up-already", `exec "${process.execPath}" "${script}"`),
      DEFAULT_BOOT_TIMEOUT_MS,
    );

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("setup");
    expect(message).toContain(
      "Metabase has no setup token, so it was set up already\nMetabase's log ends:\nStarted oejs.ServerConnector@1",
    );
    expect(await left(started)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });
});
