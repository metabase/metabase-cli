import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type DatabaseFlag, DEFAULT_BOOT_TIMEOUT_MS } from "./args";
import type { Environment } from "./handoff";
import { run } from "./run";
import { probeTrace } from "./runtime/jvm";
import { StageError } from "./stage";
import { emitLines } from "./testing/emit-lines";
import {
  fakeJavaHome,
  fakeMetabaseHome,
  HEALTHY,
  left,
  NO_SYNC_TASK,
  NOT_SET_UP,
  PROPERTIES,
  PROPERTIES_ROUTE,
  recorded,
  SETS_UP,
  STARTED_LINE,
} from "./testing/fake-metabase";

const execFileAsync = promisify(execFile);

// A fake `java` stands in for Metabase: the relay runs it in the JVM's place, with the JVM's
// arguments and its options on stdin, and its output becomes the log. Asked for its settings, as
// mb-env does before the boot, it names its own home as `java.home`.
const NEVER_BINDS = "exec /bin/sleep 600";
const EXITS_AT_ONCE = 'echo "Unable to locate a Java Runtime."\nexit 1';
// Writes the options it got on stdin, the token store's URL from its environment, and a line that
// holds no secret, to the log.
const ECHOES_ITS_SECRETS = [
  "/bin/cat",
  'echo "store at $METASTORE_DEV_SERVER_URL"',
  'echo "git sync read-only, auto import false"',
  "exit 1",
].join("\n");
const BOOT_TIMEOUT_MS = 1_500;
const TOKEN = "license-canary";
const STORE_URL = "https://store-canary.example.com";
const HEALTHY_LINE = /^Metabase is healthy at http:\/\/127\.0\.0\.1:(\d+),/;
const LOG_ENDS = "\nMetabase's log ends:\n";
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
  cwd?: string;
  contentRef?: string;
  databases?: DatabaseFlag[];
  env?: Environment;
  // Aborted as soon as the JVM is started, as a Ctrl-C during the boot would.
  interruptOnStart?: AbortController;
}

let scratch: string;
let jar: string;
let jarSha256: string;

// PROBE (temporary): what the processes are doing when the exits-at-once test stalls.
const PROBE_ROUNDS = 80;
const PROBE_AFTER_MS = 4_000;
const liveLines: string[] = [];
let probePhase = "idle";

function procRead(path: string): string {
  try {
    return readFileSync(path, "utf8").trim();
  } catch (error) {
    return `<${String(error)}>`;
  }
}

function procFds(pid: string): string {
  try {
    return readdirSync(`/proc/${pid}/fd`)
      .map((fd) => {
        try {
          return `${fd}->${readlinkSync(`/proc/${pid}/fd/${fd}`)}`;
        } catch (error) {
          return `${fd}-><${String(error)}>`;
        }
      })
      .join(" ");
  } catch (error) {
    return `<${String(error)}>`;
  }
}

function probeDump(started: number): string {
  const out: string[] = [
    `PROBE at ${String(Date.now() - started)}ms phase=${probePhase} worker=${String(process.pid)}`,
    `lines: ${JSON.stringify(liveLines)}`,
    `trace: ${probeTrace.slice(-40).join(" | ")}`,
  ];
  let ps: string;
  try {
    ps = execFileSync("ps", ["-eo", "pid,ppid,pgid,sid,stat,etimes,wchan:32,args"], {
      encoding: "utf8",
    });
  } catch (error) {
    ps = `ps failed: ${String(error)}`;
  }
  const rows = ps.split("\n").filter((row, index) => {
    if (index === 0) {
      return true;
    }
    const fields = row.trim().split(/\s+/);
    return (
      fields[1] === String(process.pid) ||
      /mb-env|exits-at-once|never-binds|bin\/cat|bin\/sleep|defunct/.test(row)
    );
  });
  out.push(...rows);
  for (const row of rows.slice(1)) {
    const pid = row.trim().split(/\s+/)[0];
    if (pid === undefined) {
      continue;
    }
    out.push(
      `pid ${pid} wchan=${procRead(`/proc/${pid}/wchan`)} syscall=${procRead(`/proc/${pid}/syscall`)}`,
      `pid ${pid} fds: ${procFds(pid)}`,
    );
  }
  return out.join("\n");
}

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "mb-env-run-test-"));
  jar = join(scratch, "metabase.jar");
  await writeFile(jar, "not a jar");
  jarSha256 = createHash("sha256").update("not a jar").digest("hex");
});

afterAll(async () => {
  await rm(scratch, { recursive: true, force: true });
});

// Runs the command (`true` unless named) against the fake `java`, and answers how the run failed.
async function attempt(setup: RunSetup): Promise<Attempt> {
  const interrupt = setup.interruptOnStart ?? new AbortController();
  const lines: string[] = [];
  const say = (line: string): void => {
    lines.push(line);
    liveLines.push(line);
    if (setup.interruptOnStart !== undefined && STARTED_LINE.test(line)) {
      setup.interruptOnStart.abort();
    }
  };
  try {
    await run({
      options: {
        jar: { kind: "file", path: jar, sha256: jarSha256 },
        content: setup.contentRef === undefined ? null : { kind: "git", ref: setup.contentRef },
        databases: setup.databases ?? [],
        bootTimeoutMs: setup.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT_MS,
        command: setup.command ?? "true",
        commandArgs: [],
      },
      cwd: setup.cwd ?? scratch,
      env: { JAVA_HOME: setup.home, PATH: process.env["PATH"], ...setup.env },
      platform: process.platform,
      cache: join(scratch, "cache"),
      signal: interrupt.signal,
      emit: emitLines(say),
    });
  } catch (error) {
    return { error, lines };
  }
  throw new Error(`the run succeeded:\n${lines.join("\n")}`);
}

// The port the run found Metabase healthy on, as it said.
function healthyPort(lines: readonly string[]): string {
  for (const line of lines) {
    const port = HEALTHY_LINE.exec(line)?.[1];
    if (port !== undefined) {
      return port;
    }
  }
  throw new Error(`run found no healthy Metabase:\n${lines.join("\n")}`);
}

function stageAndMessage(error: unknown): StageFailure {
  if (!(error instanceof StageError)) {
    throw error;
  }
  return { stage: error.stage, message: error.message };
}

async function contentRepo(): Promise<string> {
  const repo = join(scratch, "content");
  await mkdir(repo, { recursive: true });
  await writeFile(join(repo, "content.yaml"), "name: content\n");
  const git = (args: string[]) =>
    execFileAsync(
      "git",
      [
        "-c",
        "user.name=f",
        "-c",
        "user.email=f@example.com",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: repo },
    );
  await git(["init", "--quiet"]);
  await git(["add", "--all"]);
  await git(["commit", "--quiet", "--message", "content"]);
  return repo;
}

describe("run before the boot", () => {
  it("refuses a command that is not on PATH, booting nothing", async () => {
    const { error, lines } = await attempt({
      home: await fakeJavaHome(scratch, "unused", NEVER_BINDS),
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
  for (const round of Array.from({ length: PROBE_ROUNDS }, (_, index) => index)) {
    it(`fails the Metabase stage at --boot-timeout and leaves no JVM and no run folder (${String(round)})`, async () => {
      const { error, lines } = await attempt({
        home: await fakeJavaHome(scratch, "never-binds", NEVER_BINDS),
        bootTimeoutMs: BOOT_TIMEOUT_MS,
      });

      expect(stageAndMessage(error)).toEqual({
        stage: "metabase",
        message: `Metabase was not healthy within 1.5s${LOG_ENDS}`,
      });
      expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
    });

    it(`fails the Metabase stage with the log's last words when the JVM exits (${String(round)})`, async () => {
      const started = Date.now();
      liveLines.length = 0;
      probePhase = "home";
      const watchdog = setTimeout(() => {
        process.stderr.write(`${probeDump(started)}\n`);
      }, PROBE_AFTER_MS);
      try {
        const home = await fakeJavaHome(scratch, "exits-at-once", EXITS_AT_ONCE);
        probePhase = `attempt@${String(Date.now() - started)}`;
        const { error, lines } = await attempt({ home });
        probePhase = `left@${String(Date.now() - started)}`;

        expect(stageAndMessage(error)).toEqual({
          stage: "metabase",
          message: `Metabase exited 1 before it was healthy${LOG_ENDS}Unable to locate a Java Runtime.\n`,
        });
        expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
        probePhase = `done@${String(Date.now() - started)}`;
      } finally {
        clearTimeout(watchdog);
      }
    });
  }

  it("gets its secrets on stdin and shows every secret redacted in the log's last words, and nothing else", async () => {
    const { error } = await attempt({
      home: await fakeJavaHome(scratch, "echoes-its-secrets", ECHOES_ITS_SECRETS),
      env: { MB_PREMIUM_EMBEDDING_TOKEN: TOKEN, METASTORE_DEV_SERVER_URL: STORE_URL },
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
        "store at <redacted>",
        "git sync read-only, auto import false",
        "",
      ],
    });
  });

  it("fails the Metabase stage, with the log's last words, when the health check answers 500", async () => {
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome(scratch, "health-500", {
        "GET /api/health": { status: 500, body: { message: "boom" } },
      }),
    });

    const { stage, message } = stageAndMessage(error);
    expect({ stage, startsWithReason: message.startsWith("the health check failed: ") }).toEqual({
      stage: "metabase",
      startsWithReason: true,
    });
    expect(message).toContain(`${LOG_ENDS}Started oejs.ServerConnector@1`);
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("stops the JVM and deletes the run folder on an interrupt", async () => {
    const interrupt = new AbortController();
    const { lines } = await attempt({
      home: await fakeJavaHome(scratch, "interrupted", NEVER_BINDS),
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
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome(scratch, "set-up-already", {
        ...HEALTHY,
        "GET /api/session/properties": {
          status: 200,
          body: { ...PROPERTIES, "has-user-setup": true, "setup-token": null },
        },
      }),
    });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("setup");
    expect(message).toContain(
      `Metabase has no setup token, so it was set up already${LOG_ENDS}Started oejs.ServerConnector@1`,
    );
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("asks for health again when one request stalls, and goes on to setup", async () => {
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome(scratch, "stalls-once", {
        "GET /api/health": { status: 200, body: { status: "ok" }, firstDelayMs: 3_000 },
        "GET /api/session/properties": {
          status: 200,
          body: { ...PROPERTIES, "has-user-setup": true, "setup-token": null },
        },
      }),
    });

    expect(stageAndMessage(error)).toEqual({
      stage: "setup",
      message: `Metabase has no setup token, so it was set up already${LOG_ENDS}Started oejs.ServerConnector@1{HTTP/1.1, (http/1.1)}{127.0.0.1:${healthyPort(lines)}}\n`,
    });
  });

  it("redacts a secret Metabase's answer echoes into the failure", async () => {
    const { error } = await attempt({
      home: await fakeMetabaseHome(scratch, "echoes-a-secret", {
        ...HEALTHY,
        "GET /api/session/properties": { status: 200, body: NOT_SET_UP },
        "POST /api/setup": { status: 400, body: { message: `cannot reach ${STORE_URL}` } },
      }),
      env: { METASTORE_DEV_SERVER_URL: STORE_URL },
    });

    const { stage, message } = stageAndMessage(error);
    const reason = message.split(LOG_ENDS)[0];
    expect({ stage, reason }).toEqual({
      stage: "setup",
      reason: expect.stringContaining("cannot reach <redacted>"),
    });
    expect(message).not.toContain(STORE_URL);
  });

  it("fails the Metabase stage, not setup, when the JVM dies during setup", async () => {
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome(scratch, "dies-during-setup", {
        ...HEALTHY,
        [PROPERTIES_ROUTE]: { status: 200, body: NOT_SET_UP },
        "POST /api/setup": "exit",
      }),
    });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("metabase");
    expect(message).toContain(`Metabase exited 3 during setup${LOG_ENDS}Started`);
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("fails the import stage when remote sync reads back on another branch", async () => {
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome(scratch, "reads-back-another-branch", {
        ...HEALTHY,
        ...NO_SYNC_TASK,
        "GET /api/session/properties": {
          status: 200,
          body: {
            ...NOT_SET_UP,
            "token-features": { remote_sync: true },
            "git-sync-enabled": true,
            "git-sync-type": "read-only",
            "git-sync-branch": "other",
          },
        },
        "POST /api/setup": { status: 200, body: { id: "session-id" } },
        "GET /api/permissions/group": {
          status: 200,
          body: [{ id: 2, name: "Administrators", magic_group_type: "admin", member_count: 1 }],
        },
        "POST /api/api-key": {
          status: 200,
          body: {
            id: 1,
            name: "mb-env",
            masked_key: "mb_****",
            group: { id: 2, name: "Administrators" },
            created_at: "2026-12-10T00:00:00Z",
            updated_at: "2026-12-10T00:00:00Z",
            unmasked_key: "mb_fake",
          },
        },
        "GET /api/user/current": { status: 200, body: { is_superuser: true, worktree: null } },
      }),
      cwd: await contentRepo(),
      contentRef: "HEAD",
      env: { MB_PREMIUM_EMBEDDING_TOKEN: TOKEN },
    });

    const { stage, message } = stageAndMessage(error);
    expect({ stage, reason: message.split(LOG_ENDS)[0] }).toEqual({
      stage: "import",
      reason:
        'remote sync reads back as {"configured":true,"sync_type":"read-only","branch":"other"}, not read-only on branch mb-env',
    });
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });
});

describe("run against a listener that is not the Metabase it started", () => {
  it("fails the Metabase stage before it sends setup or a database a single request", async () => {
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome(scratch, "squatter", {
        ...HEALTHY,
        [PROPERTIES_ROUTE]: {
          status: 200,
          body: { ...NOT_SET_UP, "analytics-uuid": "a-squatter" },
        },
        ...SETS_UP,
      }),
      databases: [WAREHOUSE],
      env: { WAREHOUSE_URL },
    });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("metabase");
    expect(message).toContain(
      `is not the Metabase mb-env started: it reports another instance id${LOG_ENDS}`,
    );
    const sent = await recorded(scratch, "squatter");
    expect([...new Set(sent)]).toEqual(["GET /api/health", PROPERTIES_ROUTE]);
    expect(JSON.stringify({ lines, message }).includes(CANARY)).toBe(false);
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });
});

describe("run against a Metabase that refuses a database", () => {
  it("fails the setup stage with the connection's secrets masked", async () => {
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome(scratch, "refuses-database", {
        ...HEALTHY,
        [PROPERTIES_ROUTE]: { status: 200, body: NOT_SET_UP },
        ...SETS_UP,
        "POST /api/database": {
          status: 400,
          body: { message: `could not open ${WAREHOUSE_URL}: password ${CANARY} rejected` },
        },
      }),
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
