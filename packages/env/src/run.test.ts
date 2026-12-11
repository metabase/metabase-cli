import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type DatabaseFlag, DEFAULT_BOOT_TIMEOUT_MS } from "./args";
import type { Environment } from "./handoff";
import { run } from "./run";
import { StageError } from "./stage";
import {
  type FakeHome,
  type FakeMetabase,
  fakeJavaHome,
  fakeMetabaseHome,
  left,
  recorded,
  STARTED_LINE,
} from "./testing/fake-metabase";

// A fake `java` stands in for Metabase: the relay runs it in the JVM's place, with the JVM's
// arguments and its options on stdin, and its output becomes the log. Asked for its settings, as
// mb-env does before the boot, it names its own home as `java.home`.
const NEVER_BINDS = "exec /bin/sleep 600";
const EXITS_AT_ONCE = 'echo "Unable to locate a Java Runtime."\nexit 1';
// Writes the options it got on stdin, then a line that holds no secret, to the log.
const ECHOES_ITS_OPTIONS = '/bin/cat\necho "git sync read-only, auto import false"\nexit 1';
const BOOT_TIMEOUT_MS = 1_500;
const TOKEN = "license-canary";

const CANARY = "canary-7f3k9q2x";
const WAREHOUSE_URL = `postgres://warehouse:${CANARY}@127.0.0.1:5432/warehouse`;
const WAREHOUSE: DatabaseFlag = {
  name: "Warehouse",
  ref: { kind: "env", variable: "WAREHOUSE_URL" },
};

interface Attempt {
  error: unknown;
  lines: string[];
}

interface StageFailure {
  stage: string;
  message: string;
}

interface RunSetup {
  home: string;
  bootTimeoutMs?: number;
  command?: string;
  databases?: DatabaseFlag[];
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
  return fakeJavaHome(scratch, name, script);
}

// Runs the command (`true` unless named) against the fake `java`, and answers how the run failed.
async function attempt(setup: RunSetup): Promise<Attempt> {
  const interrupt = setup.interruptOnStart ?? new AbortController();
  const lines: string[] = [];
  const say = (line: string): void => {
    lines.push(line);
    if (setup.interruptOnStart !== undefined && STARTED_LINE.test(line)) {
      setup.interruptOnStart.abort();
    }
  };
  try {
    await run({
      options: {
        jar,
        sha256: jarSha256,
        content: null,
        databases: setup.databases ?? [],
        bootTimeoutMs: setup.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT_MS,
        command: setup.command ?? "true",
        commandArgs: [],
      },
      cwd: scratch,
      env: { JAVA_HOME: setup.home, PATH: process.env["PATH"], ...setup.env },
      platform: process.platform,
      signal: interrupt.signal,
      say,
    });
  } catch (error) {
    return { error, lines };
  }
  throw new Error(`the run succeeded:\n${lines.join("\n")}`);
}

function fakeHome(name: string, behaviour: Omit<FakeMetabase, "requests">): Promise<FakeHome> {
  return fakeMetabaseHome(scratch, name, behaviour);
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

    const { stage, message } = stageAndMessage(error);
    expect({ stage, lines: message.split("\n") }).toEqual({
      stage: "metabase",
      lines: [
        "Metabase exited 1 before it was healthy",
        "Metabase's log ends:",
        '"-Dmb.encryption.secret.key=<redacted>"',
        expect.stringMatching(/^"-Dmb\.analytics\.uuid=[0-9a-f-]{36}"$/),
        '"-Dmb.premium.embedding.token=<redacted>"',
        "git sync read-only, auto import false",
        "",
      ],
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

describe("run against a listener that is not the Metabase it started", () => {
  it("fails the Metabase stage before it sends setup or a database a single request", async () => {
    const { home, requests } = await fakeHome("squatter", {
      reportsOwnId: false,
      setUpAlready: false,
      diesOnSetup: false,
      databaseRefusal: "",
    });
    const { error, lines } = await attempt({
      home,
      databases: [WAREHOUSE],
      env: { WAREHOUSE_URL },
    });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("metabase");
    expect(message).toContain(
      "is not the Metabase mb-env started: it reports another instance id\nMetabase's log ends:\n",
    );
    const sent = await recorded(requests);
    expect([...new Set(sent.map(({ method, path }) => `${method} ${path}`))]).toEqual([
      "GET /api/health",
      "GET /api/session/properties",
    ]);
    expect(JSON.stringify({ sent, lines, message }).includes(CANARY)).toBe(false);
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });
});

describe("run against a Metabase that answers", () => {
  it("fails the setup stage, naming why, when Metabase was set up already", async () => {
    const { home } = await fakeHome("set-up-already", {
      reportsOwnId: true,
      setUpAlready: true,
      diesOnSetup: false,
      databaseRefusal: "",
    });
    const { error, lines } = await attempt({ home });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("setup");
    expect(message).toContain(
      "Metabase has no setup token, so it was set up already\nMetabase's log ends:\nStarted oejs.ServerConnector@1",
    );
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("fails the Metabase stage, not setup, when the JVM dies during setup", async () => {
    const { home } = await fakeHome("dies-during-setup", {
      reportsOwnId: true,
      setUpAlready: false,
      diesOnSetup: true,
      databaseRefusal: "",
    });
    const { error, lines } = await attempt({ home });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("metabase");
    expect(message).toContain("Metabase exited 3 during setup\nMetabase's log ends:\nStarted");
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("fails the setup stage with the connection's secrets masked when a database refuses", async () => {
    const { home } = await fakeHome("refuses-database", {
      reportsOwnId: true,
      setUpAlready: false,
      diesOnSetup: false,
      databaseRefusal: `could not open ${WAREHOUSE_URL}: password ${CANARY} rejected`,
    });
    const { error, lines } = await attempt({
      home,
      databases: [WAREHOUSE],
      env: { WAREHOUSE_URL },
    });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("setup");
    expect(message).toContain("could not connect Warehouse: ");
    expect(message).toContain("could not open <redacted>: password <redacted> rejected");
    expect(JSON.stringify({ lines, message }).includes(CANARY)).toBe(false);
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });
});
