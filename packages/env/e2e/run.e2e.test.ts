import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { isFileNotFoundError, parseJson, pollUntil } from "@metabase/client";
import { execa } from "execa";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { AuthStatus } from "../../cli/src/commands/auth/status";
import { DatabaseListEnvelope } from "../../cli/src/commands/db/list";
import { ProfilesFile } from "../../cli/src/core/auth/profile-record";
import { SyncStatus } from "../../cli/src/commands/git-sync/status";
import { TransformListEnvelope } from "../../cli/src/commands/transform/list";
import { isErrno } from "../src/runtime/process";
import { SHORT_COMMIT } from "../src/instance";

// Each run boots a Metabase from the jar these name: a 1.66 Enterprise jar and its SHA-256. A
// staging license token also needs `MB_RUN_MODE=dev`, which is passed on with the store URL.
const JAR_VARIABLE = "MB_ENV_E2E_JAR";
const SHA256_VARIABLE = "MB_ENV_E2E_JAR_SHA256";
const TOKEN_VARIABLE = "MB_PREMIUM_EMBEDDING_TOKEN";
const STORE_URL_VARIABLE = "METASTORE_DEV_SERVER_URL";
// A postgres the run connects with `--db`, as a URL whose password is long enough to serve as the
// canary that must reach no output and no environment of the command.
const POSTGRES_VARIABLE = "MB_ENV_E2E_POSTGRES_URL";
const MIN_CANARY_LENGTH = 16;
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
// What a fake server logs of each request it gets, as the unit tests' fake Metabase does.
const RecordedRequest = z.object({ method: z.string(), path: z.string(), body: z.string() });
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
  postgresUrl: string;
  canary: string;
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
  const postgresUrl = process.env[POSTGRES_VARIABLE];
  const missing = [
    ...(jar === undefined ? [JAR_VARIABLE] : []),
    ...(sha256 === undefined ? [SHA256_VARIABLE] : []),
    ...(path === undefined ? ["PATH"] : []),
    ...(postgresUrl === undefined ? [POSTGRES_VARIABLE] : []),
    ...(process.env[TOKEN_VARIABLE] === undefined ? [TOKEN_VARIABLE] : []),
  ];
  if (
    jar === undefined ||
    sha256 === undefined ||
    path === undefined ||
    postgresUrl === undefined ||
    missing.length > 0
  ) {
    throw new Error(`env-e2e needs ${missing.join(", ")} set`);
  }
  const canary = decodeURIComponent(new URL(postgresUrl).password);
  if (canary.length < MIN_CANARY_LENGTH) {
    throw new Error(
      `${POSTGRES_VARIABLE} needs a password of ${String(MIN_CANARY_LENGTH)} characters or more`,
    );
  }
  return { jar, sha256, path, postgresUrl, canary };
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
    expect(stderr).toContain("mb-env: SIGINT received, stopping");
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

// A fake secret manager on PATH that prints the postgres URL for exactly one reference, as the real
// one does, and fails for any other. `op` and the keychains are not available here, so their
// lookups are faked; mb-env's handling of what they print is not.
async function fakeSecretManager(program: string, args: string): Promise<void> {
  const file = join(workspace.bin, program);
  await writeFile(
    file,
    `#!/bin/sh\nif [ "$*" = '${args}' ]; then printf '%s\\n' '${prerequisites.postgresUrl}'; else exit 1; fi\n`,
  );
  await chmod(file, 0o755);
}

// Every file under `root`, `.git` included, by its bytes and modification time.
async function digest(root: string): Promise<string> {
  const hash = createHash("sha256");
  for (const file of (await readdir(root, { recursive: true, encoding: "utf8" })).toSorted()) {
    const info = await stat(join(root, file));
    hash.update(`${file}\0${String(info.mtimeMs)}\0`);
    if (info.isFile()) {
      hash.update(await readFile(join(root, file)));
    }
  }
  return hash.digest("hex");
}

function hasCanary(text: string): boolean {
  return text.includes(prerequisites.canary);
}

describe("mb-env run --db", () => {
  let result: MbEnvResult;
  let out: string;

  beforeAll(async () => {
    out = join(workspace.root, "db-run");
    await mkdir(out);
    await fakeSecretManager("op", "read op://Engineering/warehouse/url");
    await fakeSecretManager("security", "find-generic-password -s mb-env-e2e -a warehouse -w");
    await fakeSecretManager("secret-tool", "lookup service mb-env-e2e account warehouse");
    result = await runMbEnv(
      mbEnvArgs(
        [
          "--content",
          "git:HEAD",
          "--db",
          "Warehouse=env:WAREHOUSE_URL",
          "--db",
          "Warehouse (op)=op://Engineering/warehouse/url",
          "--db",
          "Warehouse (keychain)=keychain:mb-env-e2e/warehouse",
        ],
        [
          "sh",
          "-c",
          'mb db list --json > "$1" && mb transform list --json > "$2" && node -e "process.stdout.write(JSON.stringify(process.env))" > "$3"',
          "sh",
          join(out, "databases.json"),
          join(out, "transforms.json"),
          join(out, "env.json"),
        ],
      ),
      { WAREHOUSE_URL: prerequisites.postgresUrl },
    );
  }, RUN_TIMEOUT_MS);

  it("connects a database through each kind of secret reference", async () => {
    expect(result.exitCode).toBe(0);
    const databases = parseJson(
      await readFile(join(out, "databases.json"), "utf8"),
      DatabaseListEnvelope,
    );
    expect(databases).toEqual({
      data: [
        { id: expect.any(Number), name: "Warehouse", engine: "postgres" },
        { id: expect.any(Number), name: "Warehouse (keychain)", engine: "postgres" },
        { id: expect.any(Number), name: "Warehouse (op)", engine: "postgres" },
      ],
      returned: 3,
      offset: 0,
      total: 3,
      has_more: false,
      next_offset: null,
    });
  });

  it("connects the databases before the import, so content finds its database by name", async () => {
    const databases = parseJson(
      await readFile(join(out, "databases.json"), "utf8"),
      DatabaseListEnvelope,
    );
    const transforms = parseJson(
      await readFile(join(out, "transforms.json"), "utf8"),
      TransformListEnvelope,
    );
    const warehouse = databases.data.find(({ name }) => name === "Warehouse");
    expect(transforms.data.map(({ target_db_id }) => target_db_id)).toEqual([warehouse?.id]);
  });

  it("keeps the canary password out of the output and the command's environment", async () => {
    const env = parseJson(await readFile(join(out, "env.json"), "utf8"), ChildEnvironment);
    expect({
      stderr: hasCanary(result.stderr),
      stdout: hasCanary(result.stdout),
      variables: Object.entries(env)
        .filter(([, value]) => hasCanary(value))
        .map(([name]) => name),
      referencedVariable: "WAREHOUSE_URL" in env,
    }).toEqual({ stderr: false, stdout: false, variables: [], referencedVariable: false });
  });

  it("exits 2 for a literal connection URL, quoting none of it and booting nothing", async () => {
    const literal = await runMbEnv(
      mbEnvArgs(["--db", `Warehouse=${prerequisites.postgresUrl}`], ["true"]),
    );

    expect(literal.exitCode).toBe(2);
    expect(literal.stderr).toContain("mb-env: usage failed: --db 1 of 1: not a secret reference (");
    expect([hasCanary(literal.stderr), literal.stderr.includes("Metabase is starting")]).toEqual([
      false,
      false,
    ]);
  });

  it("exits 6 when the database refuses the connection, with its secrets masked", async () => {
    const wrong = new URL(prerequisites.postgresUrl);
    wrong.pathname = "/no_such_database";
    const refused = await runMbEnv(mbEnvArgs(["--db", "Warehouse=env:WAREHOUSE_URL"], ["true"]), {
      WAREHOUSE_URL: wrong.href,
    });

    expect(refused.exitCode).toBe(6);
    expect(refused.stderr).toContain("mb-env: setup failed: could not connect Warehouse: ");
    expect(hasCanary(refused.stderr)).toBe(false);
  });
});

// mb-env reads the port from its JVM's log, and here the "JVM" is a listener that is not Metabase:
// it answers health and the session properties, setup token included, as Metabase does.
const SQUATTER = `
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
const requests = process.argv.at(-1);
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    const path = request.url.split("?")[0];
    appendFileSync(requests, JSON.stringify({ method: request.method, path, body }) + "\\n");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(request.url.startsWith("/api/health") ? { status: "ok" } : {
      version: { tag: "v1.66.0" }, "has-user-setup": false, "setup-token": "squatted",
      "analytics-uuid": "a-squatter", "mcp-enabled?": false, "ai-features-enabled?": false,
    }));
  });
});
server.listen(0, "127.0.0.1", () => {
  console.log("Started oejs.ServerConnector@1{HTTP/1.1, (http/1.1)}{127.0.0.1:" + server.address().port + "}");
});
`;

describe("mb-env run against a port another listener answers", () => {
  it("exits 5 before it sends setup or a database a single request", async () => {
    const home = join(workspace.root, "squatter-java");
    const requests = join(workspace.root, "squatter.requests");
    const script = join(workspace.root, "squatter.mjs");
    await mkdir(join(home, "bin"), { recursive: true });
    await writeFile(script, SQUATTER);
    await writeFile(requests, "");
    // Asked for its settings, as mb-env does before the boot, it names its own home.
    await writeFile(
      join(home, "bin", "java"),
      [
        "#!/bin/sh",
        `if [ "$1" = "-XshowSettings:properties" ]; then echo "    java.home = ${home}" >&2; exit 0; fi`,
        `exec "${process.execPath}" "${script}" "${requests}"`,
        "",
      ].join("\n"),
    );
    await chmod(join(home, "bin", "java"), 0o755);

    const squatted = await runMbEnv(mbEnvArgs(["--db", "Warehouse=env:WAREHOUSE_URL"], ["true"]), {
      JAVA_HOME: home,
      WAREHOUSE_URL: prerequisites.postgresUrl,
    });

    expect(squatted.exitCode).toBe(5);
    expect(squatted.stderr).toContain(
      "is not the Metabase mb-env started: it reports another instance id",
    );
    const sent = (await readFile(requests, "utf8")).split("\n").filter((line) => line !== "");
    const routes = sent.map((line) => {
      const { method, path } = parseJson(line, RecordedRequest);
      return `${method} ${path}`;
    });
    expect([...new Set(routes)]).toEqual(["GET /api/health", "GET /api/session/properties"]);
    expect([hasCanary(squatted.stderr), sent.some(hasCanary)]).toEqual([false, false]);
  });
});

describe("mb-env run with file: content", () => {
  it("loads an uncommitted edit and leaves the repository untouched", async () => {
    const edited = join(workspace.root, "edited");
    await cp(workspace.repo, edited, { recursive: true });
    const transform = join(edited, "collections/transforms/transforms/order_totals.yaml");
    const text = await readFile(transform, "utf8");
    await writeFile(transform, text.replace("name: Order totals", "name: Order totals, edited"));
    const before = await digest(edited);

    const fromFiles = await runMbEnv(
      mbEnvArgs(["--content", "file:."], ["mb", "transform", "list", "--json"]),
      {},
      edited,
    );

    expect(fromFiles.exitCode).toBe(0);
    expect(fromFiles.stderr).toContain("mb-env: snapshotted file:. as ");
    expect(parseJson(fromFiles.stdout, TransformListEnvelope)).toEqual({
      ...ORDER_TOTALS,
      data: [{ ...ORDER_TOTALS.data[0], name: "Order totals, edited" }],
    });
    expect(await digest(edited)).toBe(before);
  });
});

// `up`'s ready line: the profile, the URL and mb-env's pid.
const READY_LINE = /mb-env: ready: mb -p (\S+) reaches (http:\/\/127\.0\.0\.1:\d+); pid (\d+) /;
const RELOAD_LINE = /^mb-env: (reloading the content|reloaded .*|reload failed.*)$/;
const RELOADING = "mb-env: reloading the content";
// What `security find-generic-password` exits with when the keychain holds no such item.
const KEYCHAIN_ITEM_NOT_FOUND = 44;
const KEYCHAIN_SERVICE = "metabase-cli";
const TRANSFORM_FILE = "collections/transforms/transforms/order_totals.yaml";
const BROKEN_FILE = "collections/transforms/broken.yaml";

function startUpProcess(profile: string, flags: string[], cwd: string) {
  return execa(
    "node",
    [
      MB_ENV,
      "up",
      "--jar",
      prerequisites.jar,
      "--sha256",
      prerequisites.sha256,
      ...flags,
      "--save-profile",
      profile,
    ],
    { cwd, env: mbEnvEnvironment({}), extendEnv: false, reject: false, detached: true },
  );
}

interface UpSession {
  child: ReturnType<typeof startUpProcess>;
  stderr(): string;
  // mb-env's pid, as the ready line names it.
  pid: number;
  url: string;
  jvm: StartedJvm;
}

// `up` started in its own process group, once it says it is ready.
async function startUp(profile: string, flags: string[], cwd: string): Promise<UpSession> {
  const child = startUpProcess(profile, flags, cwd);
  let stderr = "";
  let exited = false;
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  void child.finally(() => {
    exited = true;
  });
  await pollUntil(
    async () => ({ stderr, exited }),
    (state) => READY_LINE.test(state.stderr) || state.exited,
    { intervalMs: 500, timeoutMs: RUN_TIMEOUT_MS },
  );
  const ready = READY_LINE.exec(stderr);
  if (ready?.[2] === undefined || ready[3] === undefined) {
    throw new Error(`mb-env up was never ready:\n${stderr}`);
  }
  return {
    child,
    stderr: () => stderr,
    pid: Number(ready[3]),
    url: ready[2],
    jvm: jvmNamedIn(stderr),
  };
}

function reloadLines(stderr: string): string[] {
  return stderr.split("\n").filter((line) => RELOAD_LINE.test(line));
}

// Asks for a reload, then waits until the reloads it set going are all done.
async function reload(session: UpSession): Promise<string[]> {
  const before = reloadLines(session.stderr()).length;
  process.kill(session.pid, "SIGUSR1");
  const lines = await pollUntil(
    async () => reloadLines(session.stderr()),
    (now) => now.length > before && now.at(-1) !== RELOADING,
    { intervalMs: 500, timeoutMs: RUN_TIMEOUT_MS },
  );
  return lines.slice(before);
}

// `mb` as the person runs it: their config home, no Metabase in the environment, no token.
async function mbCli(args: string[]): Promise<MbEnvResult> {
  const { [TOKEN_VARIABLE]: _token, ...env } = mbEnvEnvironment({});
  const { exitCode, stdout, stderr } = await execa("node", [MB_CLI, ...args], {
    cwd: workspace.root,
    env,
    extendEnv: false,
    reject: false,
    timeout: RUN_TIMEOUT_MS,
  });
  return { exitCode, stdout, stderr };
}

// A profile the person saved before `up`, which `up` must leave alone. Its server refuses at once.
const NEIGHBOUR = "neighbour";

async function saveNeighbour(): Promise<void> {
  const { [TOKEN_VARIABLE]: _token, ...env } = mbEnvEnvironment({});
  const { exitCode, stderr } = await execa(
    "node",
    [
      MB_CLI,
      "auth",
      "login",
      "--url",
      "http://127.0.0.1:9",
      "-p",
      NEIGHBOUR,
      "--api-key",
      "-",
      "--skip-verify",
    ],
    {
      cwd: workspace.root,
      env: { ...env, MB_CLI_DISABLE_KEYRING: "1" },
      extendEnv: false,
      reject: false,
      input: "mb_neighbour",
    },
  );
  if (exitCode !== 0) {
    throw new Error(`mb auth login -p ${NEIGHBOUR} exited ${String(exitCode)}:\n${stderr}`);
  }
}

async function transformNames(profile: string): Promise<string[]> {
  const listed = await mbCli(["-p", profile, "transform", "list", "--json"]);
  if (listed.exitCode !== 0) {
    throw new Error(
      `mb -p ${profile} transform list exited ${String(listed.exitCode)}:\n${listed.stderr}`,
    );
  }
  return parseJson(listed.stdout, TransformListEnvelope).data.map(({ name }) => name);
}

// The profiles `mb auth list` would list, read from the file it lists them from. The command itself
// would probe every saved profile's server, the seeded prod one included, and write the result back.
async function savedProfiles(): Promise<string[]> {
  const file = await readFile(profilesFile(workspace.configHome), "utf8");
  return parseJson(file, ProfilesFile).profiles.map(({ name }) => name);
}

// The exit code of a keychain lookup for the API key `mb` would keep for the profile. It reads the
// item's attributes only, never its secret.
async function keychainLookup(profile: string): Promise<number | undefined> {
  const { exitCode } = await execa(
    "security",
    ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", `profile:${profile}:apiKey`],
    { reject: false, stdout: "ignore", stderr: "ignore" },
  );
  return exitCode;
}

async function rename(repo: string, name: string): Promise<void> {
  const file = join(repo, TRANSFORM_FILE);
  const text = await readFile(file, "utf8");
  await writeFile(file, text.replace(/^name: .*$/m, `name: ${name}`));
}

interface StoppedUp {
  exitCode: number | undefined;
  stderr: string;
  profiles: string[];
  left: Left;
}

async function stopUp(session: UpSession, signal: NodeJS.Signals): Promise<StoppedUp> {
  process.kill(session.pid, signal);
  const { exitCode, stderr } = await session.child;
  return { exitCode, stderr, profiles: await savedProfiles(), left: await left(session.jvm) };
}

describe("mb-env up --save-profile with file: content, reloaded and stopped by SIGTERM", () => {
  const profile = "wt-a";
  let repo: string;
  let session: UpSession;
  let whileUp: {
    pidIsMbEnv: boolean;
    names: string[];
    status: z.infer<typeof AuthStatus>;
    keychain: number | undefined;
  };
  let second: MbEnvResult & { profilesUnchanged: boolean };
  let reloads: {
    edited: string[];
    editedNames: string[];
    broken: string[];
    aliveAfterBroken: boolean;
    namesAfterBroken: string[];
    fixed: string[];
    fixedNames: string[];
    burst: string[];
    burstNames: string[];
  };
  let stopped: StoppedUp;
  let keychainAfter: number | undefined;
  let profilesBefore: string[];

  beforeAll(async () => {
    repo = join(workspace.root, "up-files");
    await cp(workspace.repo, repo, { recursive: true });
    await saveNeighbour();
    profilesBefore = await savedProfiles();
    session = await startUp(profile, ["--content", "file:."], repo);
    try {
      const status = await mbCli(["auth", "status", "-p", profile, "--json"]);
      whileUp = {
        pidIsMbEnv: session.pid === session.child.pid,
        names: await transformNames(profile),
        status: parseJson(status.stdout, AuthStatus),
        keychain: process.platform === "darwin" ? await keychainLookup(profile) : undefined,
      };

      const profilesFileBefore = await readFile(profilesFile(workspace.configHome));
      const collision = await runMbEnv(
        [
          MB_ENV,
          "up",
          "--jar",
          prerequisites.jar,
          "--sha256",
          prerequisites.sha256,
          "--save-profile",
          profile,
        ],
        {},
        repo,
      );
      second = {
        ...collision,
        profilesUnchanged: (await readFile(profilesFile(workspace.configHome))).equals(
          profilesFileBefore,
        ),
      };

      await rename(repo, "Order totals, reloaded");
      const edited = await reload(session);
      const editedNames = await transformNames(profile);
      await writeFile(join(repo, BROKEN_FILE), "name: [unclosed\n");
      const broken = await reload(session);
      const aliveAfterBroken = isAlive(session.pid);
      const namesAfterBroken = await transformNames(profile);
      await rm(join(repo, BROKEN_FILE));
      await rename(repo, "Order totals, fixed");
      const fixed = await reload(session);
      const fixedNames = await transformNames(profile);
      await rename(repo, "Order totals, burst");
      const burstStart = reloadLines(session.stderr()).length;
      process.kill(session.pid, "SIGUSR1");
      process.kill(session.pid, "SIGUSR1");
      process.kill(session.pid, "SIGUSR1");
      const burstNames = await pollUntil(
        async () => transformNames(profile),
        (names) => names.includes("Order totals, burst"),
        { intervalMs: 1_000, timeoutMs: RUN_TIMEOUT_MS },
      );
      const burst = await pollUntil(
        async () => reloadLines(session.stderr()).slice(burstStart),
        // An empty slice has no last line, which would read as a reload done.
        (lines) => lines.length > 0 && lines.at(-1) !== RELOADING,
        { intervalMs: 500, timeoutMs: RUN_TIMEOUT_MS },
      );
      reloads = {
        edited,
        editedNames,
        broken,
        aliveAfterBroken,
        namesAfterBroken,
        fixed,
        fixedNames,
        burst,
        burstNames,
      };

      stopped = await stopUp(session, "SIGTERM");
      keychainAfter = process.platform === "darwin" ? await keychainLookup(profile) : undefined;
    } finally {
      signalGroup(session.child.pid ?? session.pid, "SIGKILL");
    }
  }, RUN_TIMEOUT_MS * 2);

  it("serves the content to mb -p <name> while it runs, and names its own pid", () => {
    expect({
      pidIsMbEnv: whileUp.pidIsMbEnv,
      names: whileUp.names,
      profile: whileUp.status.profile,
      present: whileUp.status.present,
      url: whileUp.status.url,
      method: whileUp.status.method,
    }).toEqual({
      pidIsMbEnv: true,
      names: ["Order totals"],
      profile,
      present: true,
      url: session.url,
      method: "apiKey",
    });
  });

  it("exits 2 before it boots when another up names the same profile, leaving the profile as it was", () => {
    expect({
      exitCode: second.exitCode,
      booted: second.stderr.includes("Metabase is starting"),
      profilesUnchanged: second.profilesUnchanged,
    }).toEqual({ exitCode: 2, booted: false, profilesUnchanged: true });
    expect(second.stderr).toContain(
      `mb-env: usage failed: the mb profile ${profile} exists already, and up never overwrites one. If an up that could not clean up left it, remove it with: mb auth logout -p ${profile} --yes`,
    );
  });

  it("loads an edit on SIGUSR1", () => {
    expect({ lines: reloads.edited, names: reloads.editedNames }).toEqual({
      lines: [
        RELOADING,
        expect.stringMatching(
          new RegExp(`^mb-env: reloaded file:\\. \\([0-9a-f]{${String(SHORT_COMMIT)}}\\)$`),
        ),
      ],
      names: ["Order totals, reloaded"],
    });
  });

  it("keeps serving the last content when a reload fails, and loads the fix on the next SIGUSR1", () => {
    expect({
      broken: reloads.broken,
      alive: reloads.aliveAfterBroken,
      namesAfterBroken: reloads.namesAfterBroken,
      fixed: reloads.fixed,
      fixedNames: reloads.fixedNames,
    }).toEqual({
      broken: [
        RELOADING,
        expect.stringContaining(
          "mb-env: reload failed, still serving the last content: the import ended errored: ",
        ),
      ],
      alive: true,
      namesAfterBroken: ["Order totals, reloaded"],
      fixed: [RELOADING, expect.stringContaining("mb-env: reloaded file:. (")],
      fixedNames: ["Order totals, fixed"],
    });
  });

  it("never runs two reloads at once when SIGUSR1 comes in a burst, and loads the last edit", () => {
    const pairs = reloads.burst.filter((_, index) => index % 2 === 0);
    const ends = reloads.burst.filter((_, index) => index % 2 === 1);
    // Three signals give one reload, or two when the later ones fold into one after the first.
    expect({
      oneOrTwoReloads: pairs.length >= 1 && pairs.length <= 2,
      starts: pairs.every((line) => line === RELOADING),
      ends: ends.every((line) => line.startsWith("mb-env: reloaded file:. ")),
      balanced: pairs.length === ends.length,
      names: reloads.burstNames,
    }).toEqual({
      oneOrTwoReloads: true,
      starts: true,
      ends: true,
      balanced: true,
      names: ["Order totals, burst"],
    });
  });

  it("exits 0 on SIGTERM, removing its profile, the JVM and the run folder, and no other profile", () => {
    expect({
      before: profilesBefore,
      exitCode: stopped.exitCode,
      profiles: stopped.profiles,
      left: stopped.left,
    }).toEqual({
      before: [PROD_PROFILE.name, NEIGHBOUR],
      exitCode: 0,
      profiles: [PROD_PROFILE.name, NEIGHBOUR],
      left: { jvmAlive: false, runFolderLeft: false },
    });
    expect(stopped.stderr).toContain(`mb-env: removed the mb profile ${profile}\n`);
  });

  it.runIf(process.platform === "darwin")("writes no keychain item for the profile", () => {
    expect([whileUp.keychain, keychainAfter]).toEqual([
      KEYCHAIN_ITEM_NOT_FOUND,
      KEYCHAIN_ITEM_NOT_FOUND,
    ]);
  });
});

describe("mb-env up stopped by SIGINT", () => {
  it("exits 0, removing the profile, the JVM and the run folder", async () => {
    const before = await savedProfiles();
    const session = await startUp("wt-int", [], workspace.repo);
    try {
      const names = await transformNames("wt-int");

      const stopped = await stopUp(session, "SIGINT");

      expect({
        names,
        exitCode: stopped.exitCode,
        profiles: stopped.profiles,
        left: stopped.left,
      }).toEqual({
        names: [],
        exitCode: 0,
        profiles: before,
        left: { jvmAlive: false, runFolderLeft: false },
      });
    } finally {
      signalGroup(session.child.pid ?? session.pid, "SIGKILL");
    }
  });
});

describe("mb-env up with git: content, reloaded and stopped by SIGHUP", () => {
  it("loads the commit the ref names after it moves, then exits 0 on SIGHUP, removing the profile", async () => {
    const clone = join(workspace.root, "up-git");
    await execFileAsync("git", ["clone", "--quiet", `file://${workspace.repo}`, clone]);
    const profilesBefore = await savedProfiles();
    const session = await startUp("wt-hup", ["--content", "git:HEAD"], clone);
    try {
      const before = await transformNames("wt-hup");
      await rename(clone, "Order totals, committed");
      await git(clone, ["commit", "--quiet", "--all", "--message", "rename"]);
      const commit = (
        await execFileAsync("git", ["rev-parse", "HEAD"], { cwd: clone })
      ).stdout.trim();

      const lines = await reload(session);
      const after = await transformNames("wt-hup");
      const stopped = await stopUp(session, "SIGHUP");

      expect({
        before,
        lines,
        after,
        exitCode: stopped.exitCode,
        profiles: stopped.profiles,
        left: stopped.left,
      }).toEqual({
        before: ["Order totals"],
        lines: [RELOADING, `mb-env: reloaded git:HEAD (${commit.slice(0, SHORT_COMMIT)})`],
        after: ["Order totals, committed"],
        exitCode: 0,
        profiles: profilesBefore,
        left: { jvmAlive: false, runFolderLeft: false },
      });
    } finally {
      signalGroup(session.child.pid ?? session.pid, "SIGKILL");
    }
  });
});

describe("mb-env up killed with kill -9", () => {
  it("leaves no JVM and no run folder, and the next up names the logout for the profile it left", async () => {
    const profile = "wt-kill";
    const before = await savedProfiles();
    const session = await startUp(profile, [], workspace.repo);
    try {
      session.child.kill("SIGKILL");
      await session.child;
      const gone = await left(session.jvm);
      const profilesLeft = await savedProfiles();

      const next = await runMbEnv([
        MB_ENV,
        "up",
        "--jar",
        prerequisites.jar,
        "--sha256",
        prerequisites.sha256,
        "--save-profile",
        profile,
      ]);
      const logout = await mbCli(["auth", "logout", "-p", profile, "--yes"]);

      expect({
        gone,
        profilesLeft,
        exitCode: next.exitCode,
        logout: logout.exitCode,
        profiles: await savedProfiles(),
      }).toEqual({
        gone: { jvmAlive: false, runFolderLeft: false },
        profilesLeft: [...before, profile],
        exitCode: 2,
        logout: 0,
        profiles: before,
      });
      expect(next.stderr).toContain(`remove it with: mb auth logout -p ${profile} --yes`);
    } finally {
      signalGroup(session.child.pid ?? session.pid, "SIGKILL");
    }
  });
});
