import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { isFileNotFoundError, parseJson, pollUntil } from "@metabase/client";
import { execa } from "execa";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { ProfilesFile } from "../../cli/src/core/auth/profile-record";
import { SyncStatus } from "../../cli/src/commands/git-sync/status";
import { TransformListEnvelope } from "../../cli/src/commands/transform/list";
import { isErrno } from "../src/runtime/process";

// Each run boots a Metabase from the jar these name: a 1.66 Enterprise jar and its SHA-256. A
// staging license token also needs `MB_RUN_MODE=dev`, which is passed on with the store URL.
const JAR_VARIABLE = "MB_ENV_E2E_JAR";
const SHA256_VARIABLE = "MB_ENV_E2E_JAR_SHA256";
const TOKEN_VARIABLE = "MB_PREMIUM_EMBEDDING_TOKEN";
const STORE_URL_VARIABLE = "METASTORE_DEV_SERVER_URL";
// macOS sets `__CF_USER_TEXT_ENCODING` in every process, so it is passed on to keep the command's
// environment comparable.
const PASSED_ON = [
  "HOME",
  "TMPDIR",
  "JAVA_HOME",
  "MB_RUN_MODE",
  STORE_URL_VARIABLE,
  "__CF_USER_TEXT_ENCODING",
];
const REDACTED_VARIABLES: ReadonlySet<string> = new Set([TOKEN_VARIABLE, STORE_URL_VARIABLE]);

const PACKAGE = resolve(fileURLToPath(import.meta.url), "../..");
const MB_ENV = join(PACKAGE, "dist", "mb-env.mjs");
// `mb` through its CLI only: the binary this repo builds.
const MB_CLI = resolve(PACKAGE, "..", "cli", "dist", "cli.mjs");
const FIXTURE = join(PACKAGE, "e2e", "fixture");
const RUN_TIMEOUT_MS = 300_000;
const GONE_WITHIN_MS = 60_000;
const BROKEN_BRANCH = "broken";
// A person's saved `prod` profile, written as `mb` writes the file.
const PROD_PROFILE = {
  name: "prod",
  url: "https://prod.example.com",
  apiKey: "mb_prod_placeholder",
  oauth: null,
  worktree: null,
  lastProbe: null,
  lastFailure: null,
};
const SEEDED_PROFILES = `${JSON.stringify(ProfilesFile.parse({ profiles: [PROD_PROFILE] }), null, 2)}\n`;
// Logs in as the run's own profile with the handed-over key, then prints the profiles file.
const LOGS_IN =
  'mb auth login --json </dev/null >/dev/null && cat "$XDG_CONFIG_HOME/metabase-cli/profiles.json"';
// Ignores both SIGTERM and the Ctrl-C, as a stuck command may: only SIGKILL ends it. It touches
// `$READY` once the trap is set, so no signal arrives before it.
const IGNORES_INTERRUPTS =
  'trap "" TERM INT; : > "$READY"; exec sleep 600 </dev/null >/dev/null 2>&1';
const EXIT_LINE = /mb-env: exit \d+ after /;
const STARTED_LINE = /Metabase is starting \(pid (\d+), run folder (.+)\)/;
// A command that outlives mb-env lets go of the pipes it inherited, or the run would not end until
// it does. Given `$COMMAND_PID`, it writes its pid, which leads its process group, there.
const LINGERING_COMMAND =
  '[ -z "$COMMAND_PID" ] || echo $$ > "$COMMAND_PID"; exec sleep 60 </dev/null >/dev/null 2>&1';
const ORDER_TOTALS = {
  returned: 1,
  offset: 0,
  total: 1,
  has_more: false,
  next_offset: null,
  data: [
    {
      id: expect.any(Number),
      name: "Order totals",
      description: null,
      source_type: "native",
      target_db_id: expect.any(Number),
      target_table_id: null,
      target: {
        type: "table",
        database: expect.any(Number),
        schema: "public",
        name: "order_totals",
      },
    },
  ],
};

const ChildEnvironment = z.record(z.string(), z.string());
const ProbeReport = z.object({ putExit: z.number().nullable(), status: z.string() });

// With the key mb-env hands over, points git-sync at another branch and reads the status back,
// then runs `mb` with the rest of its arguments.
const REPOINT_PROBE = `
import { writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const [, , reportFile, ...listArgs] = process.argv;
const mb = (args, stdio) => spawnSync("mb", args, { stdio, encoding: "utf8" });
const put = mb(["setting", "set", "git-sync-branch", JSON.stringify("other")], "ignore");
const status = mb(["git-sync", "status", "--json"], ["ignore", "pipe", "inherit"]);
writeFileSync(reportFile, JSON.stringify({ putExit: put.status, status: status.stdout }));
process.exit(spawnSync("mb", listArgs, { stdio: "inherit" }).status ?? 1);
`;
// A fake JVM stuck in its shutdown: it ignores SIGTERM, which only SIGKILL gets past.
const IGNORES_SIGTERM = 'trap "" TERM\nexec /bin/sleep 600';
// The same, but it says in its log that the stop's SIGTERM came.
const LOGS_SIGTERM =
  'trap \'echo "got SIGTERM"\' TERM\necho "trap set"\nwhile :; do /bin/sleep 1; done';

// A fake `java` running `body`; asked for its settings, it names its own home.
function fakeJava(home: string, body: string): string {
  return [
    "#!/bin/sh",
    `if [ "$1" = "-XshowSettings:properties" ]; then echo "    java.home = ${home}" >&2; exit 0; fi`,
    body,
    "",
  ].join("\n");
}

interface Prerequisites {
  jar: string;
  sha256: string;
  path: string;
}

interface Workspace {
  root: string;
  repo: string;
  bin: string;
  configHome: string;
}

interface MbEnvResult {
  exitCode: number | undefined;
  stdout: string;
  stderr: string;
}

interface StartedJvm {
  pid: number;
  runFolder: string;
}

interface Left {
  jvmAlive: boolean;
  runFolderLeft: boolean;
}

const execFileAsync = promisify(execFile);
let prerequisites: Prerequisites;
let workspace: Workspace;

function readPrerequisites(): Prerequisites {
  const jar = process.env[JAR_VARIABLE];
  const sha256 = process.env[SHA256_VARIABLE];
  const path = process.env["PATH"];
  const missing = [
    ...(jar === undefined ? [JAR_VARIABLE] : []),
    ...(sha256 === undefined ? [SHA256_VARIABLE] : []),
    ...(path === undefined ? ["PATH"] : []),
    ...(process.env[TOKEN_VARIABLE] === undefined ? [TOKEN_VARIABLE] : []),
  ];
  if (jar === undefined || sha256 === undefined || path === undefined || missing.length > 0) {
    throw new Error(`env-e2e needs ${missing.join(", ")} set`);
  }
  return { jar, sha256, path };
}

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync(
    "git",
    ["-c", "user.name=fixture", "-c", "user.email=f@example.com", ...args],
    {
      cwd,
    },
  );
}

// The fixture committed in a repository of its own, with a branch whose commit adds a file Metabase
// cannot read, an `mb` on `PATH` that runs this checkout's build, and a config home holding a profile.
async function createWorkspace(): Promise<Workspace> {
  const root = await mkdtemp(join(tmpdir(), "mb-env-e2e-"));
  const repo = join(root, "repo");
  const bin = join(root, "bin");
  const configHome = join(root, "config");
  await cp(FIXTURE, repo, { recursive: true });
  await git(repo, ["init", "--quiet", "--initial-branch=main"]);
  await git(repo, ["add", "--all"]);
  await git(repo, ["commit", "--quiet", "--message", "fixture"]);
  await git(repo, ["switch", "--quiet", "--create", BROKEN_BRANCH]);
  await writeFile(join(repo, "collections/transforms/broken.yaml"), "name: [unclosed\n");
  await git(repo, ["add", "--all"]);
  await git(repo, ["commit", "--quiet", "--message", "broken"]);
  await git(repo, ["switch", "--quiet", "main"]);
  await mkdir(bin);
  await writeFile(join(bin, "mb"), `#!/bin/sh\nexec node "${MB_CLI}" "$@"\n`);
  await chmod(join(bin, "mb"), 0o755);
  await mkdir(join(configHome, "metabase-cli"), { recursive: true });
  await writeFile(profilesFile(configHome), SEEDED_PROFILES);
  return { root, repo, bin, configHome };
}

function profilesFile(configHome: string): string {
  return join(configHome, "metabase-cli", "profiles.json");
}

// mb-env's environment, on an allowlist so nothing from the developer's shell reaches the run.
function mbEnvEnvironment(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const passed = PASSED_ON.flatMap((name) => {
    const value = process.env[name];
    return value === undefined || value === "" ? [] : [[name, value]];
  });
  return {
    ...Object.fromEntries(passed),
    PATH: `${workspace.bin}:${prerequisites.path}`,
    XDG_CONFIG_HOME: workspace.configHome,
    // Passed on without being read: mb-env needs it, and the test never looks at it.
    [TOKEN_VARIABLE]: process.env[TOKEN_VARIABLE],
    ...extra,
  };
}

function mbEnvArgs(flags: string[], command: string[]): string[] {
  return [
    MB_ENV,
    "run",
    "--jar",
    prerequisites.jar,
    "--sha256",
    prerequisites.sha256,
    ...flags,
    "--",
    ...command,
  ];
}

async function runMbEnv(
  args: string[],
  extra: NodeJS.ProcessEnv = {},
  cwd: string = workspace.repo,
): Promise<MbEnvResult> {
  const { exitCode, stdout, stderr } = await execa("node", args, {
    cwd,
    env: mbEnvEnvironment(extra),
    extendEnv: false,
    reject: false,
    timeout: RUN_TIMEOUT_MS,
  });
  return { exitCode, stdout, stderr };
}

// mb-env in a process group of its own, as a terminal's foreground job is, with its stderr read as
// it comes.
function startMbEnv(args: string[], extra: NodeJS.ProcessEnv = {}) {
  return execa("node", args, {
    cwd: workspace.repo,
    env: mbEnvEnvironment(extra),
    extendEnv: false,
    reject: false,
    detached: true,
  });
}

// Waits until mb-env runs the command, or reports its exit first, which fails the wait at once.
async function startedJvm(stderr: () => string, commandLine: string): Promise<StartedJvm> {
  const running = `mb-env: running ${commandLine}`;
  const said = await pollUntil(
    async () => stderr(),
    (text) => text.includes(running) || EXIT_LINE.test(text),
    { intervalMs: 500, timeoutMs: RUN_TIMEOUT_MS },
  );
  if (!said.includes(running)) {
    throw new Error(`mb-env ended before it ran the command:\n${said}`);
  }
  return jvmNamedIn(said);
}

function jvmNamedIn(said: string): StartedJvm {
  const match = STARTED_LINE.exec(said);
  const pid = match?.[1];
  const runFolder = match?.[2];
  if (pid === undefined || runFolder === undefined) {
    throw new Error(`mb-env named no JVM:\n${said}`);
  }
  return { pid: Number(pid), runFolder };
}

// A secret's value never reaches an assertion's diff: its variable is compared by presence alone.
function redacted(env: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).map(([name, value]) => [
      name,
      REDACTED_VARIABLES.has(name) ? "[secret]" : value,
    ]),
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

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    if (!isErrno(error, "ESRCH")) {
      throw error;
    }
  }
}

interface FakeRun {
  run: ReturnType<typeof startMbEnv>;
  jvm: StartedJvm;
}

// mb-env, in a process group of its own, booting a fake JVM that never becomes healthy; answers once
// the JVM is started.
async function startFakeJvm(name: string, body: string): Promise<FakeRun> {
  const home = join(workspace.root, name);
  const jar = join(workspace.root, `${name}.jar`);
  await mkdir(join(home, "bin"), { recursive: true });
  await writeFile(join(home, "bin", "java"), fakeJava(home, body));
  await chmod(join(home, "bin", "java"), 0o755);
  await writeFile(jar, name);
  const run = startMbEnv([MB_ENV, "run", "--jar", jar, "--sha256", sha256Of(name), "--", "true"], {
    JAVA_HOME: home,
  });
  let stderr = "";
  run.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  const said = await pollUntil(
    async () => stderr,
    (text) => STARTED_LINE.test(text),
    { intervalMs: 200, timeoutMs: RUN_TIMEOUT_MS },
  );
  return { run, jvm: jvmNamedIn(said) };
}

function sha256Of(text: string): string {
  return createHash("sha256").update(text).digest("hex");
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
    { intervalMs: 500, timeoutMs: GONE_WITHIN_MS },
  );
}

beforeAll(async () => {
  prerequisites = readPrerequisites();
  workspace = await createWorkspace();
});

afterAll(async () => {
  await rm(workspace.root, { recursive: true, force: true });
});

describe("mb-env run with git: content", () => {
  let profilesBefore: Buffer;
  let result: MbEnvResult;

  beforeAll(async () => {
    profilesBefore = await readFile(profilesFile(workspace.configHome));
    result = await runMbEnv(
      mbEnvArgs(["--content", "git:HEAD"], ["mb", "-p", "prod", "transform", "list", "--json"]),
    );
  }, RUN_TIMEOUT_MS);

  it("exits 0 with `mb -p prod` listing the fixture's transforms from the throwaway", () => {
    expect(result.exitCode).toBe(0);
    expect(parseJson(result.stdout, TransformListEnvelope)).toEqual(ORDER_TOTALS);
  });

  it("leaves profiles.json byte-identical, mb auth logout included", async () => {
    expect(result.stderr).toContain("mb-env: stopped Metabase and deleted ");
    expect(result.stderr).not.toContain("mb auth logout");
    expect(await readFile(profilesFile(workspace.configHome))).toEqual(profilesBefore);
  });
});

describe("mb-env run whose command logs in", () => {
  it("logs the run's profile out at the end, leaving prod's file byte-identical", async () => {
    const profilesBefore = await readFile(profilesFile(workspace.configHome));

    const loggedIn = await runMbEnv(mbEnvArgs([], ["sh", "-c", LOGS_IN]));

    expect(loggedIn.exitCode).toBe(0);
    const during = parseJson(loggedIn.stdout, ProfilesFile).profiles.map((profile) => profile.name);
    expect(during).toEqual(["prod", expect.stringMatching(/^env-[0-9a-f]{8}$/)]);
    expect(await readFile(profilesFile(workspace.configHome))).toEqual(profilesBefore);
  });
});

describe("mb-env run from a shallow checkout, whose command tries to repoint remote sync", () => {
  let result: MbEnvResult;
  let report: z.infer<typeof ProbeReport>;

  beforeAll(async () => {
    const shallow = join(workspace.root, "shallow");
    await execFileAsync("git", [
      "clone",
      "--quiet",
      "--depth",
      "1",
      `file://${workspace.repo}`,
      shallow,
    ]);
    const probe = join(workspace.root, "repoint-probe.mjs");
    const reportFile = join(workspace.root, "repoint-report.json");
    await writeFile(probe, REPOINT_PROBE);
    result = await runMbEnv(
      mbEnvArgs(
        ["--content", "git:HEAD"],
        ["node", probe, reportFile, "transform", "list", "--json"],
      ),
      {},
      shallow,
    );
    report = parseJson(await readFile(reportFile, "utf8"), ProbeReport);
  }, RUN_TIMEOUT_MS);

  it("loads the commit a depth-1 clone holds, as CI checks one out", () => {
    expect(result.exitCode).toBe(0);
    expect(parseJson(result.stdout, TransformListEnvelope)).toEqual(ORDER_TOTALS);
  });

  it("keeps remote sync read-only on its own branch after the handed-over key stores another", () => {
    const status = parseJson(report.status, SyncStatus);
    expect({
      putExit: report.putExit,
      remote_configured: status.remote_configured,
      sync_type: status.sync_type,
      branch: status.branch,
    }).toEqual({ putExit: 0, remote_configured: true, sync_type: "read-only", branch: "mb-env" });
  });
});

describe("mb-env run hands off to the command", () => {
  it("changes exactly MB_URL, MB_API_KEY, MB_PROFILE and MB_CLI_DISABLE_KEYRING and removes the secrets", async () => {
    const extra = {
      MB_WORKTREE_ID: "7",
      METABASE_WORKTREE_ID: "8",
      OP_SERVICE_ACCOUNT_TOKEN: "op-canary",
      ENV_CANARY: "kept",
    };
    const handedOff = await runMbEnv(
      mbEnvArgs([], ["node", "-e", "process.stdout.write(JSON.stringify(process.env))"]),
      extra,
    );
    expect(handedOff.exitCode).toBe(0);
    const {
      [TOKEN_VARIABLE]: _token,
      [STORE_URL_VARIABLE]: _storeUrl,
      MB_WORKTREE_ID: _worktree,
      METABASE_WORKTREE_ID: _legacyWorktree,
      OP_SERVICE_ACCOUNT_TOKEN: _op,
      ...kept
    } = mbEnvEnvironment(extra);
    expect(redacted(parseJson(handedOff.stdout, ChildEnvironment))).toEqual(
      redacted({
        ...ChildEnvironment.parse(kept),
        MB_URL: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/),
        MB_API_KEY: expect.stringMatching(/^mb_/),
        MB_PROFILE: expect.stringMatching(/^env-[0-9a-f]{8}$/),
        MB_CLI_DISABLE_KEYRING: "1",
      }),
    );
  });

  it("exits 10 when the command exits 1", async () => {
    const failed = await runMbEnv(mbEnvArgs([], ["sh", "-c", "exit 1"]));
    expect(failed.exitCode).toBe(10);
    expect(failed.stderr).toContain("mb-env: sh exited 1");
  });
});

describe("mb-env fails by stage", () => {
  it("exits 2 when run is missing before --, without booting anything", async () => {
    const missingRun = await runMbEnv([MB_ENV, "--", "mb", "transform", "list"]);
    expect(missingRun.exitCode).toBe(2);
    expect(missingRun.stderr).toContain('mb-env: usage failed: missing "run" before "--"');
  });

  it("exits 3 when the jar's SHA-256 differs", async () => {
    const wrong = "0".repeat(64);
    const mismatch = await runMbEnv([
      MB_ENV,
      "run",
      "--jar",
      prerequisites.jar,
      "--sha256",
      wrong,
      "--",
      "true",
    ]);
    expect(mismatch.exitCode).toBe(3);
    expect(mismatch.stderr).toContain(
      `mb-env: check failed: ${resolve(prerequisites.jar)} has SHA-256 ${prerequisites.sha256}, not ${wrong}`,
    );
  });

  it("exits 7 when the commit holds a file Metabase cannot read", async () => {
    const broken = await runMbEnv(mbEnvArgs(["--content", `git:${BROKEN_BRANCH}`], ["true"]));
    expect(broken.exitCode).toBe(7);
    expect(broken.stderr).toContain("mb-env: import failed: the import ended errored: ");
  });
});

describe("mb-env interrupted", () => {
  it("exits 130 on a Ctrl-C that also ends the command, leaving no JVM and no run folder", async () => {
    const run = startMbEnv(mbEnvArgs([], ["sh", "-c", LINGERING_COMMAND]));
    let stderr = "";
    run.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    const group = run.pid;
    if (group === undefined) {
      throw new Error("mb-env did not start");
    }
    const jvm = await startedJvm(() => stderr, `sh -c ${LINGERING_COMMAND}`);

    // A terminal's Ctrl-C reaches the whole foreground group: mb-env and the command alike.
    signalGroup(group, "SIGINT");
    const { exitCode } = await run;

    expect(exitCode).toBe(130);
    expect(stderr).toContain("mb-env: interrupted");
    expect(await left(jvm)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("exits 130 on a Ctrl-C the command ignores, ending it with SIGKILL after the grace period", async () => {
    const ready = join(workspace.root, "interrupts-ignored");
    const run = startMbEnv(mbEnvArgs([], ["sh", "-c", IGNORES_INTERRUPTS]), { READY: ready });
    let stderr = "";
    run.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    const group = run.pid;
    if (group === undefined) {
      throw new Error("mb-env did not start");
    }
    try {
      const jvm = await startedJvm(() => stderr, `sh -c ${IGNORES_INTERRUPTS}`);
      await pollUntil(
        async () => exists(ready),
        (found) => found,
        { intervalMs: 100, timeoutMs: GONE_WITHIN_MS },
      );

      signalGroup(group, "SIGINT");
      const { exitCode } = await run;

      expect(exitCode).toBe(130);
      expect(await left(jvm)).toEqual({ jvmAlive: false, runFolderLeft: false });
    } finally {
      signalGroup(group, "SIGKILL");
    }
  });

  it("exits 5 when Metabase dies while the command runs", async () => {
    const run = startMbEnv(mbEnvArgs([], ["sh", "-c", LINGERING_COMMAND]));
    let stderr = "";
    run.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    const group = run.pid;
    if (group === undefined) {
      throw new Error("mb-env did not start");
    }
    try {
      const jvm = await startedJvm(() => stderr, `sh -c ${LINGERING_COMMAND}`);

      process.kill(jvm.pid, "SIGKILL");
      const { exitCode } = await run;

      expect(exitCode).toBe(5);
      expect(stderr).toContain(
        "mb-env: metabase failed: Metabase was killed by SIGKILL while sh ran",
      );
      expect(await left(jvm)).toEqual({ jvmAlive: false, runFolderLeft: false });
    } finally {
      signalGroup(group, "SIGKILL");
    }
  });

  it("still kills a JVM stuck on SIGTERM when mb-env is killed during its stop", async () => {
    const { run, jvm } = await startFakeJvm("stuck-in-stop", LOGS_SIGTERM);

    // The interrupt starts the stop, whose SIGTERM to the JVM's group the JVM survives; a second,
    // harder kill ends mb-env during the stop's grace period. The lifeline must outlive both.
    const log = join(jvm.runFolder, "metabase.log");
    const logSays = async (line: string): Promise<string> =>
      pollUntil(
        async () => readFile(log, "utf8"),
        (text) => text.includes(line),
        { intervalMs: 100, timeoutMs: GONE_WITHIN_MS },
      );
    await logSays("trap set");
    run.kill("SIGINT");
    await logSays("got SIGTERM");
    run.kill("SIGKILL");
    await run;

    expect(await left(jvm)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("kills a JVM stuck on SIGTERM and deletes its folder after kill -9 of mb-env", async () => {
    const { run, jvm } = await startFakeJvm("stuck-java", IGNORES_SIGTERM);

    run.kill("SIGKILL");
    await run;

    expect(await left(jvm)).toEqual({ jvmAlive: false, runFolderLeft: false });
  });

  it("leaves no JVM and no run folder after kill -9 of mb-env", async () => {
    const commandPid = join(workspace.root, "lingering-command.pid");
    const run = startMbEnv(mbEnvArgs([], ["sh", "-c", LINGERING_COMMAND]), {
      COMMAND_PID: commandPid,
    });
    let stderr = "";
    run.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    const group = run.pid;
    if (group === undefined) {
      throw new Error("mb-env did not start");
    }
    try {
      const jvm = await startedJvm(() => stderr, `sh -c ${LINGERING_COMMAND}`);
      expect({ jvmAlive: isAlive(jvm.pid), runFolderLeft: await exists(jvm.runFolder) }).toEqual({
        jvmAlive: true,
        runFolderLeft: true,
      });

      run.kill("SIGKILL");
      await run;

      expect(await left(jvm)).toEqual({ jvmAlive: false, runFolderLeft: false });
    } finally {
      signalGroup(group, "SIGKILL");
      // The command, in a process group of its own, outlives mb-env's SIGKILL.
      if (await exists(commandPid)) {
        signalGroup(Number((await readFile(commandPid, "utf8")).trim()), "SIGKILL");
      }
    }
  });
});
