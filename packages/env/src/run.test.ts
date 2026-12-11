import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { isFileNotFoundError, pollUntil } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_BOOT_TIMEOUT_MS } from "./args";
import { createEmitter, eventText } from "./events";
import type { Environment } from "./handoff";
import { run } from "./run";
import { isErrno } from "./runtime/process";
import { StageError } from "./stage";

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
const GONE_WITHIN_MS = 10_000;
const TOKEN = "license-canary";
const STORE_URL = "https://store-canary.example.com";
const STARTED_LINE = /Metabase is starting \(pid (\d+), run folder (.+)\)/;
const LOG_ENDS = "\nMetabase's log ends:\n";

// What a fake Metabase answers, by method and path: a status and a JSON body, or an exit, as a JVM
// that dies answers.
interface FakeAnswer {
  status: number;
  body: unknown;
  // How long the first answer waits, as a JVM busy booting may.
  firstDelayMs?: number;
}
type FakeRoutes = Readonly<Record<string, FakeAnswer | "exit">>;

const HEALTHY: FakeRoutes = { "GET /api/health": { status: 200, body: { status: "ok" } } };
const PROPERTIES = {
  version: { tag: "v1.66.0" },
  "mcp-enabled?": false,
  "ai-features-enabled?": false,
};
const NOT_SET_UP = { ...PROPERTIES, "has-user-setup": false, "setup-token": "setup-token" };

function fakeMetabase(routes: FakeRoutes): string {
  return `
import { createServer } from "node:http";
const routes = ${JSON.stringify(routes)};
const answered = new Set();
const server = createServer((request, response) => {
  const key = request.method + " " + request.url.split("?")[0];
  const route = routes[key];
  if (route === "exit") {
    process.exit(3);
  }
  if (route === undefined) {
    response.writeHead(404);
    return response.end();
  }
  const delay = answered.has(key) ? 0 : (route.firstDelayMs ?? 0);
  answered.add(key);
  setTimeout(() => {
    response.writeHead(route.status, { "content-type": "application/json" });
    response.end(JSON.stringify(route.body));
  }, delay);
});
server.listen(0, "127.0.0.1", () => {
  console.log("Started oejs.ServerConnector@1{HTTP/1.1, (http/1.1)}{127.0.0.1:" + server.address().port + "}");
});
`;
}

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
  cwd?: string;
  contentRef?: string;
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

async function fakeMetabaseHome(name: string, routes: FakeRoutes): Promise<string> {
  const script = join(scratch, `${name}.mjs`);
  await writeFile(script, fakeMetabase(routes));
  return javaHome(name, `exec "${process.execPath}" "${script}"`);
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
        contentRef: setup.contentRef ?? null,
        bootTimeoutMs: setup.bootTimeoutMs ?? DEFAULT_BOOT_TIMEOUT_MS,
        command: setup.command ?? "true",
        commandArgs: [],
      },
      cwd: setup.cwd ?? scratch,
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
      message: `Metabase was not healthy within 1.5s${LOG_ENDS}`,
    });
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("fails the Metabase stage with the log's last words when the JVM exits", async () => {
    const { error, lines } = await attempt({
      home: await javaHome("exits-at-once", EXITS_AT_ONCE),
    });

    expect(stageAndMessage(error)).toEqual({
      stage: "metabase",
      message: `Metabase exited 1 before it was healthy${LOG_ENDS}Unable to locate a Java Runtime.\n`,
    });
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("gets its secrets on stdin and shows every secret redacted in the log's last words, and nothing else", async () => {
    const { error } = await attempt({
      home: await javaHome("echoes-its-secrets", ECHOES_ITS_SECRETS),
      env: { MB_PREMIUM_EMBEDDING_TOKEN: TOKEN, METASTORE_DEV_SERVER_URL: STORE_URL },
    });

    expect(stageAndMessage(error)).toEqual({
      stage: "metabase",
      message: [
        `Metabase exited 1 before it was healthy${LOG_ENDS}"-Dmb.encryption.secret.key=<redacted>"`,
        '"-Dmb.premium.embedding.token=<redacted>"',
        "store at <redacted>",
        "git sync read-only, auto import false",
        "",
      ].join("\n"),
    });
  });

  it("fails the Metabase stage, with the log's last words, when the health check answers 500", async () => {
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome("health-500", {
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
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome("set-up-already", {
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
    const { error } = await attempt({
      home: await fakeMetabaseHome("stalls-once", {
        "GET /api/health": { status: 200, body: { status: "ok" }, firstDelayMs: 3_000 },
        "GET /api/session/properties": {
          status: 200,
          body: { ...PROPERTIES, "has-user-setup": true, "setup-token": null },
        },
      }),
    });

    expect(stageAndMessage(error)).toEqual({
      stage: "setup",
      message: expect.stringMatching(
        /^Metabase has no setup token, so it was set up already\nMetabase's log ends:\nStarted oejs\.ServerConnector@1\{HTTP\/1\.1, \(http\/1\.1\)\}\{127\.0\.0\.1:\d+\}\n$/,
      ),
    });
  });

  it("redacts a secret Metabase's answer echoes into the failure", async () => {
    const { error } = await attempt({
      home: await fakeMetabaseHome("echoes-a-secret", {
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
      home: await fakeMetabaseHome("dies-during-setup", {
        ...HEALTHY,
        "GET /api/session/properties": "exit",
      }),
    });

    const { stage, message } = stageAndMessage(error);
    expect(stage).toBe("metabase");
    expect(message).toContain(`Metabase exited 3 during setup${LOG_ENDS}Started`);
    expect(await left(lines)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("fails the import stage when remote sync reads back on another branch", async () => {
    const { error, lines } = await attempt({
      home: await fakeMetabaseHome("reads-back-another-branch", {
        ...HEALTHY,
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
