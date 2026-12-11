import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isFileNotFoundError, parseJson, pollUntil } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { type DatabaseFlag, DEFAULT_BOOT_TIMEOUT_MS } from "./args";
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

const CANARY = "canary-7f3k9q2x";
const WAREHOUSE_URL = `postgres://warehouse:${CANARY}@127.0.0.1:5432/warehouse`;
const WAREHOUSE: DatabaseFlag = {
  name: "Warehouse",
  ref: { kind: "env", variable: "WAREHOUSE_URL" },
};

// How the fake Metabase answers. It appends each request it receives to `requests`.
interface FakeMetabase {
  requests: string;
  // Whether it reports the instance id mb-env gave the JVM, as the JVM mb-env started does.
  reportsOwnId: boolean;
  setUpAlready: boolean;
  // Whether it exits when setup is called, as a JVM that dies during setup would.
  diesOnSetup: boolean;
  // What it answers a database create with, as Metabase does a connection it cannot open.
  databaseRefusal: string;
}

// An HTTP server that logs Jetty's line naming its port, answers health, the session properties,
// setup and the API key as Metabase does, and refuses every database.
function fakeMetabase(config: FakeMetabase): string {
  return `
import { appendFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
const config = ${JSON.stringify(config)};
const options = readFileSync("/dev/stdin", "utf8");
const instanceId = /-Dmb\\.analytics\\.uuid=([0-9a-f-]+)/.exec(options)?.[1] ?? null;
const answer = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};
const ROUTES = {
  "/api/health": () => [200, { status: "ok" }],
  "/api/session/properties": () => [200, {
    version: { tag: "v1.66.0" },
    "has-user-setup": config.setUpAlready,
    "setup-token": config.setUpAlready ? null : "setup-token",
    "analytics-uuid": config.reportsOwnId ? instanceId : "a-squatter",
    "mcp-enabled?": false,
    "ai-features-enabled?": false,
  }],
  "/api/setup": () => config.diesOnSetup ? process.exit(3) : [200, { id: "session" }],
  "/api/permissions/group": () => [200, [
    { id: 2, name: "Administrators", magic_group_type: "admin", member_count: 1 },
  ]],
  "/api/api-key": () => [200, {
    id: 1, name: "mb-env", masked_key: "mb_****", unmasked_key: "mb_fake",
    group: { id: 2, name: "Administrators" },
    created_at: "2026-12-10T00:00:00Z", updated_at: "2026-12-10T00:00:00Z",
  }],
  "/api/database": () => [400, { message: config.databaseRefusal }],
};
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    const path = request.url.split("?")[0];
    appendFileSync(config.requests, JSON.stringify({ method: request.method, path, body }) + "\\n");
    const route = ROUTES[path];
    if (route === undefined) {
      return answer(response, 404, {});
    }
    const [status, json] = route();
    answer(response, status, json);
  });
});
server.listen(0, "127.0.0.1", () => {
  console.log("Started oejs.ServerConnector@1{HTTP/1.1, (http/1.1)}{127.0.0.1:" + server.address().port + "}");
});
`;
}

const RecordedRequest = z.object({ method: z.string(), path: z.string(), body: z.string() });
type RecordedRequest = z.infer<typeof RecordedRequest>;

interface FakeHome {
  home: string;
  requests: string;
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

// A fake `java` running the fake Metabase, and the file its requests go to.
async function fakeMetabaseHome(
  name: string,
  behaviour: Omit<FakeMetabase, "requests">,
): Promise<FakeHome> {
  const requests = join(scratch, `${name}.requests`);
  const script = join(scratch, `${name}.mjs`);
  await writeFile(requests, "");
  await writeFile(script, fakeMetabase({ ...behaviour, requests }));
  return { home: await javaHome(name, `exec "${process.execPath}" "${script}"`), requests };
}

async function recorded(requests: string): Promise<RecordedRequest[]> {
  const lines = (await readFile(requests, "utf8")).split("\n").filter((line) => line !== "");
  return lines.map((line) => parseJson(line, RecordedRequest));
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
    const { home, requests } = await fakeMetabaseHome("squatter", {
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
    const { home } = await fakeMetabaseHome("set-up-already", {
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
    const { home } = await fakeMetabaseHome("dies-during-setup", {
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
    const { home } = await fakeMetabaseHome("refuses-database", {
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
