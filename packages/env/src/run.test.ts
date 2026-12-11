import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isFileNotFoundError, pollUntil } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_BOOT_TIMEOUT_MS } from "./args";
import { createEmitter, eventText } from "./events";
import type { Environment } from "./handoff";
import { run } from "./run";
import { isErrno } from "./runtime/process";
import { StageError } from "./stage";

// A fake `java` stands in for Metabase: the relay runs it in the JVM's place, with the JVM's
// arguments and its options on stdin, and its output becomes the log. Asked for its settings, as
// mb-env does before the boot, it names its own home as `java.home`.
const NEVER_BINDS = "exec /bin/sleep 600";
const EXITS_AT_ONCE = 'echo "Unable to locate a Java Runtime."\nexit 1';
// Writes the options it got on stdin, then a line that holds no secret, to the log.
const ECHOES_ITS_OPTIONS = '/bin/cat\necho "git sync read-only, auto import false"\nexit 1';
const BOOT_TIMEOUT_MS = 1_500;
const GONE_WITHIN_MS = 10_000;
const TOKEN = "license-canary";
const STARTED_LINE = /Metabase is starting \(pid (\d+), run folder (.+)\)/;

// Answers healthy, then answers the session properties as `properties` says: a setup already
// done, as a Metabase someone set up first would, or by exiting, as a JVM that dies would.
function fakeMetabase(properties: string): string {
  return `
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
    ${properties}
  }
  response.writeHead(404);
  response.end();
});
server.listen(0, "127.0.0.1", () => {
  console.log("Started oejs.ServerConnector@1{HTTP/1.1, (http/1.1)}{127.0.0.1:" + server.address().port + "}");
});
`;
}

const SET_UP_ALREADY = fakeMetabase(`return answer(response, {
      version: { tag: "v1.66.0" },
      "has-user-setup": true,
      "setup-token": null,
      "mcp-enabled?": false,
      "ai-features-enabled?": false,
    });`);
const DIES_DURING_SETUP = fakeMetabase("process.exit(3);");

interface StartedJvm {
  pid: number;
  runFolder: string;
}

interface Attempt {
  error: unknown;
  lines: string[];
}

interface StageFailure {
  stage: string;
  message: string;
}

interface Left {
  jvmAlive: boolean;
  runFolderLeft: boolean;
}

interface RunSetup {
  home: string;
  bootTimeoutMs?: number;
  command?: string;
  env?: Environment;
  // Aborted as soon as the JVM is started, as a Ctrl-C during the boot would.
  interruptOnStart?: AbortController;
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
  const java = join(home, "bin", "java");
  await mkdir(join(home, "bin"), { recursive: true });
  const settings = `if [ "$1" = "-XshowSettings:properties" ]; then echo "    java.home = ${home}" >&2; exit 0; fi`;
  await writeFile(java, `#!/bin/sh\n${settings}\n${script}\n`);
  await chmod(java, 0o755);
  return home;
}

// Runs the command (`true` unless named) against the fake `java`, and answers how the run failed.
async function attempt(setup: RunSetup): Promise<Attempt> {
  const interrupt = setup.interruptOnStart ?? new AbortController();
  // The lines a person reads, as the entry writes them from the events.
  const lines: string[] = [];
  const emit = createEmitter({
    job: "run-test",
    now: () => new Date(),
    write: (event) => {
      const line = eventText(event);
      if (line === null) {
        return;
      }
      lines.push(line);
      if (setup.interruptOnStart !== undefined && STARTED_LINE.test(line)) {
        setup.interruptOnStart.abort();
      }
    },
  });
  try {
    await run({
      options: {
        jar: { kind: "file", path: jar, sha256: jarSha256 },
        contentRef: null,
        bootTimeoutMs: setup.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT_MS,
        command: setup.command ?? "true",
        commandArgs: [],
      },
      cwd: scratch,
      env: { JAVA_HOME: setup.home, PATH: process.env["PATH"], ...setup.env },
      cache: join(scratch, "cache"),
      signal: interrupt.signal,
      emit,
    });
  } catch (error) {
    return { error, lines };
  }
  throw new Error(`the run succeeded:\n${lines.join("\n")}`);
}

function startedJvm(lines: readonly string[]): StartedJvm {
  for (const line of lines) {
    const match = STARTED_LINE.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      return { pid: Number(match[1]), runFolder: match[2] };
    }
  }
  throw new Error(`run named no JVM:\n${lines.join("\n")}`);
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

async function left(lines: readonly string[]): Promise<Left> {
  const { pid, runFolder } = startedJvm(lines);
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

describe("run before the boot", () => {
  it("refuses a command that is not on PATH, booting nothing", async () => {
    const { error, lines } = await attempt({
      home: await javaHome("unused", NEVER_BINDS),
      command: "no-such-command-for-mb-env",
    });

    expect({ ...stageAndMessage(error), lines }).toEqual({
      stage: "check",
      message: "no no-such-command-for-mb-env on PATH",
      lines: [],
    });
  });

  it("refuses a java that names no java.home, booting nothing", async () => {
    const home = join(scratch, "no-java-home");
    await mkdir(join(home, "bin"), { recursive: true });
    await writeFile(join(home, "bin", "java"), "#!/bin/sh\nexit 1\n");
    await chmod(join(home, "bin", "java"), 0o755);
    const { error, lines } = await attempt({ home });

    expect({ ...stageAndMessage(error), lines }).toEqual({
      stage: "check",
      message: `${join(home, "bin", "java")} does not run, or names no java.home`,
      lines: [],
    });
  });
});

describe("run against a JVM that never becomes healthy", () => {
  it("fails the Metabase stage at --boot-timeout and leaves no JVM and no run folder", async () => {
    const { error, lines } = await attempt({
      home: await javaHome("never-binds", NEVER_BINDS),
      bootTimeoutMs: BOOT_TIMEOUT_MS,
    });

    expect(stageAndMessage(error)).toEqual({
      stage: "metabase",
      message: "Metabase was not healthy within 1.5s\nMetabase's log ends:\n",
    });
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("fails the Metabase stage with the log's last words when the JVM exits", async () => {
    const { error, lines } = await attempt({
      home: await javaHome("exits-at-once", EXITS_AT_ONCE),
    });

    expect(stageAndMessage(error)).toEqual({
      stage: "metabase",
      message:
        "Metabase exited 1 before it was healthy\nMetabase's log ends:\nUnable to locate a Java Runtime.\n",
    });
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("gets its secrets on stdin and shows them redacted in the log's last words, and nothing else", async () => {
    const { error } = await attempt({
      home: await javaHome("echoes-its-options", ECHOES_ITS_OPTIONS),
      env: { MB_PREMIUM_EMBEDDING_TOKEN: TOKEN },
    });

    expect(stageAndMessage(error)).toEqual({
      stage: "metabase",
      message: [
        "Metabase exited 1 before it was healthy",
        "Metabase's log ends:",
        '"-Dmb.encryption.secret.key=<redacted>"',
        '"-Dmb.premium.embedding.token=<redacted>"',
        "git sync read-only, auto import false",
        "",
      ].join("\n"),
    });
  });

  it("stops the JVM and deletes the run folder on an interrupt", async () => {
    const interrupt = new AbortController();
    const { lines } = await attempt({
      home: await javaHome("interrupted", NEVER_BINDS),
      interruptOnStart: interrupt,
    });

    expect({ aborted: interrupt.signal.aborted, ...(await left(lines)) }).toEqual({
      aborted: true,
      jvmAlive: false,
      runFolderLeft: false,
    });
  });
});

describe("run against a Metabase that answers", () => {
  it("fails the setup stage, naming why, when Metabase was set up already", async () => {
    const script = join(scratch, "set-up-already.mjs");
    await writeFile(script, SET_UP_ALREADY);
    const { error, lines } = await attempt({
      home: await javaHome("set-up-already", `exec "${process.execPath}" "${script}"`),
    });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("setup");
    expect(message).toContain(
      "Metabase has no setup token, so it was set up already\nMetabase's log ends:\nStarted oejs.ServerConnector@1",
    );
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("fails the Metabase stage, not setup, when the JVM dies during setup", async () => {
    const script = join(scratch, "dies-during-setup.mjs");
    await writeFile(script, DIES_DURING_SETUP);
    const { error, lines } = await attempt({
      home: await javaHome("dies-during-setup", `exec "${process.execPath}" "${script}"`),
    });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("metabase");
    expect(message).toContain("Metabase exited 3 during setup\nMetabase's log ends:\nStarted");
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });
});
