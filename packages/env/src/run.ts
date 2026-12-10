import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { errorMessage, TimeoutError } from "@metabase/client";

import type { RunOptions } from "./args";
import { childEnv, type Environment, runProfile, TOKEN_VARIABLE } from "./handoff";
import { importCommit, setUp, waitHealthy } from "./metabase";
import { spawnJvm, type Jvm } from "./runtime/jvm";
import { capture, findOnPath, isErrno, ProcessFailure, startCommand } from "./runtime/process";
import { type ChildExit, commandExitCode, StageError } from "./stage";

const LOOPBACK = "127.0.0.1";
// The branch of the run's own bare repository that remote sync tracks.
const CONTENT_BRANCH = "mb-env";
const SECRET_BYTES = 32;
const RUN_ID_BYTES = 4;
const LOG_TAIL_LINES = 30;
// Metabase logs each request at DEBUG, which would push the reason out of the tail.
const DEBUG_MARK = " DEBUG ";
const GIT = "git";
// A staging license token checks against the staging store, which Metabase uses only in a non-prod
// run mode. That mode also opens `/api/testing` without sign-in on loopback, so it passes through
// only when the caller sets it.
const STORE_VARIABLES = ["MB_RUN_MODE", "METASTORE_DEV_SERVER_URL"] as const;

export interface RunIo {
  signal: AbortSignal;
  say(line: string): void;
}

interface Checked {
  java: string;
  token: string;
  content: Content | null;
}

interface Content {
  ref: string;
  repo: string;
  commit: string;
}

export async function run(options: RunOptions, io: RunIo): Promise<number> {
  const checked = await check(options, process.env);
  const runDir = await mkdtemp(join(tmpdir(), "mb-env-"));
  const runId = randomBytes(RUN_ID_BYTES).toString("hex");
  let jvm: Jvm | null = null;
  let handoff: Environment | null = null;
  try {
    const remote = join(runDir, "content.git");
    if (checked.content !== null) {
      await initRemote(remote);
    }
    const port = await freePort();
    const url = `http://${LOOPBACK}:${port}`;
    const logFile = join(runDir, "metabase.log");
    jvm = spawnJvm({
      java: checked.java,
      jar: options.jar,
      runDir,
      logFile,
      env: jvmEnv(runDir, port, process.env),
      properties: jvmProperties(checked.token, checked.content === null ? null : remote),
    });
    const runMode = process.env["MB_RUN_MODE"];
    if (runMode !== undefined && runMode !== "prod") {
      io.say(`warning: MB_RUN_MODE=${runMode} opens /api/testing without sign-in on ${LOOPBACK}`);
    }
    io.say(`Metabase (pid ${jvm.pid}) is booting on ${url}, folder ${runDir}`);
    await bootOrExplain(jvm, url, options.bootTimeoutMs, io.signal, logFile, checked.token);
    io.say("Metabase is healthy");
    const { apiKey } = await withLogTail(logFile, checked.token, async () => {
      const done = await setUp(url, io.signal);
      if (checked.content !== null) {
        await moveBranch(remote, checked.content);
        await importCommit(done.admin, CONTENT_BRANCH, checked.content.commit, io.signal);
        io.say(`imported git:${checked.content.ref} (${checked.content.commit})`);
      }
      return done;
    });
    handoff = childEnv(process.env, { url, apiKey, runId });
    io.say(`running ${options.command} with MB_URL=${url}`);
    return await runCommand(options, handoff, jvm, io);
  } finally {
    await stop(jvm, runDir, handoff, runProfile(runId), io);
  }
}

async function check(options: RunOptions, env: Environment): Promise<Checked> {
  const token = env[TOKEN_VARIABLE];
  if (token === undefined || token === "") {
    throw new StageError(
      "check",
      `${TOKEN_VARIABLE} is not set; mb-env needs an Enterprise license token with remote sync`,
    );
  }
  const java = await findOnPath("java", env["PATH"]);
  if (java === null) {
    throw new StageError("check", "no java on PATH");
  }
  const actual = await sha256Of(options.jar);
  if (actual !== options.sha256) {
    throw new StageError("check", `${options.jar} has SHA-256 ${actual}, not ${options.sha256}`);
  }
  const content = options.contentRef === null ? null : await resolveContent(options.contentRef);
  return { java, token, content };
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash("sha256");
  try {
    await new Promise<void>((resolve, reject) => {
      createReadStream(path)
        .on("data", (chunk) => hash.update(chunk))
        .on("end", resolve)
        .on("error", reject);
    });
  } catch (error) {
    if (isErrno(error, "ENOENT") || isErrno(error, "EISDIR")) {
      throw new StageError("check", `no jar at ${path}`);
    }
    throw error;
  }
  return hash.digest("hex");
}

async function resolveContent(ref: string): Promise<Content> {
  const cwd = process.cwd();
  try {
    const repo = await capture(GIT, ["rev-parse", "--show-toplevel"], cwd, process.env);
    const commit = await capture(
      GIT,
      ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`],
      cwd,
      process.env,
    );
    return { ref, repo, commit };
  } catch (error) {
    if (error instanceof ProcessFailure) {
      throw new StageError("check", `git:${ref} names no commit in ${cwd}: ${error.message}`);
    }
    throw error;
  }
}

// Remote sync boots on a commit of no content: an import of content before setup would add the
// content's users and end the setup token.
async function initRemote(remote: string): Promise<void> {
  // JGit clones the remote's HEAD, so HEAD names the branch.
  await capture(
    GIT,
    ["init", "--bare", "--quiet", `--initial-branch=${CONTENT_BRANCH}`, remote],
    tmpdir(),
    process.env,
  );
  const emptyTree = await capture(
    GIT,
    ["hash-object", "-t", "tree", "-w", "/dev/null"],
    remote,
    process.env,
  );
  const empty = await capture(
    GIT,
    [
      "-c",
      "user.name=mb-env",
      "-c",
      "user.email=mb-env@localhost",
      "commit-tree",
      emptyTree,
      "-m",
      "mb-env: no content",
    ],
    remote,
    process.env,
  );
  await capture(GIT, ["update-ref", `refs/heads/${CONTENT_BRANCH}`, empty], remote, process.env);
}

async function moveBranch(remote: string, content: Content): Promise<void> {
  try {
    await capture(
      GIT,
      [
        "fetch",
        "--quiet",
        "--no-tags",
        content.repo,
        `+${content.commit}:refs/heads/${CONTENT_BRANCH}`,
      ],
      remote,
      process.env,
    );
  } catch (error) {
    if (error instanceof ProcessFailure) {
      throw new StageError(
        "import",
        `could not copy ${content.commit} into the run's repository: ${error.message}`,
      );
    }
    throw error;
  }
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, LOOPBACK, resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === "string") {
    throw new Error("the OS gave no port");
  }
  return address.port;
}

function jvmEnv(runDir: string, port: number, parent: Environment): Record<string, string> {
  const store: Record<string, string> = {};
  for (const name of STORE_VARIABLES) {
    const value = parent[name];
    if (value !== undefined) {
      store[name] = value;
    }
  }
  return {
    ...store,
    MB_JETTY_HOST: LOOPBACK,
    MB_JETTY_PORT: String(port),
    MB_DB_TYPE: "h2",
    MB_DB_FILE: join(runDir, "metabase"),
    MB_PLUGINS_DIR: join(runDir, "plugins"),
    MB_LOAD_SAMPLE_CONTENT: "false",
    MB_CHECK_FOR_UPDATES: "false",
    MB_ANON_TRACKING_ENABLED: "false",
    MB_COLORIZE_LOGS: "false",
  };
}

// Sent on stdin, so none reaches a command line, an environment or the disk. A setting set from a
// system property is fixed: Metabase refuses to change it through its API, so `<command>`'s admin
// key cannot repoint remote sync.
function jvmProperties(token: string, remote: string | null): Record<string, string> {
  const secrets = {
    "mb.premium.embedding.token": token,
    "mb.encryption.secret.key": randomBytes(SECRET_BYTES).toString("base64"),
  };
  if (remote === null) {
    return secrets;
  }
  return {
    ...secrets,
    "mb.git.sync.url": remote,
    "mb.git.sync.branch": CONTENT_BRANCH,
    "mb.git.sync.type": "read-only",
    "mb.git.sync.auto.import": "false",
  };
}

async function bootOrExplain(
  jvm: Jvm,
  url: string,
  timeoutMs: number,
  signal: AbortSignal,
  logFile: string,
  token: string,
): Promise<void> {
  const gone = new AbortController();
  void jvm.exited.then(() => gone.abort());
  try {
    await waitHealthy(url, timeoutMs, AbortSignal.any([signal, gone.signal]));
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }
    const tail = await logTail(logFile, token);
    if (gone.signal.aborted) {
      throw new StageError(
        "metabase",
        `Metabase exited (${describeExit(await jvm.exited)}) before it was healthy. Its log ends:\n${tail}`,
      );
    }
    if (error instanceof TimeoutError) {
      throw new StageError(
        "metabase",
        `Metabase was not healthy within ${timeoutMs / 1000}s. Its log ends:\n${tail}`,
      );
    }
    throw new StageError("metabase", `Metabase's health check failed: ${errorMessage(error)}`);
  }
}

// Metabase's own words for a failed setup or import send the reader to its log, which the run
// folder's deletion would take with it.
async function withLogTail<T>(logFile: string, token: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StageError) {
      throw new StageError(
        error.stage,
        `${error.message}\nMetabase's log ends:\n${await logTail(logFile, token)}`,
      );
    }
    throw error;
  }
}

async function logTail(logFile: string, token: string): Promise<string> {
  const text = await readFile(logFile, "utf8");
  const lines = text.split("\n").filter((line) => !line.includes(DEBUG_MARK));
  return lines.slice(-LOG_TAIL_LINES).join("\n").replaceAll(token, "<redacted>");
}

function describeExit(exit: ChildExit): string {
  return exit.signal === null ? `code ${exit.code}` : `signal ${exit.signal}`;
}

async function runCommand(
  options: RunOptions,
  env: Environment,
  jvm: Jvm,
  io: RunIo,
): Promise<number> {
  io.signal.throwIfAborted();
  const command = startCommand(options.command, options.commandArgs, env);
  let jvmDied = false;
  void jvm.exited.then(() => {
    jvmDied = true;
    command.terminate();
  });
  io.signal.addEventListener("abort", () => command.terminate(), { once: true });
  let exit: ChildExit;
  try {
    exit = await command.exited;
  } catch (error) {
    io.say(`could not start ${options.command}: ${errorMessage(error)}`);
    return commandExitCode({ code: null, signal: null });
  }
  io.signal.throwIfAborted();
  if (jvmDied) {
    throw new StageError(
      "metabase",
      `Metabase exited (${describeExit(await jvm.exited)}) while ${options.command} ran`,
    );
  }
  io.say(`${options.command} exited (${describeExit(exit)})`);
  return commandExitCode(exit);
}

async function stop(
  jvm: Jvm | null,
  runDir: string,
  handoff: Environment | null,
  profile: string,
  io: RunIo,
): Promise<void> {
  if (jvm !== null) {
    jvm.kill();
    await jvm.exited;
  }
  if (handoff !== null) {
    await logOut(handoff, profile, io);
  }
  await rm(runDir, { recursive: true, force: true });
  io.say(`stopped Metabase and deleted ${runDir}`);
}

// A login inside `<command>` wrote this profile; logout of an absent one changes nothing.
async function logOut(env: Environment, profile: string, io: RunIo): Promise<void> {
  const mb = await findOnPath("mb", process.env["PATH"]);
  if (mb === null) {
    return;
  }
  try {
    await capture(mb, ["auth", "logout", "-p", profile, "--yes"], tmpdir(), env);
  } catch (error) {
    io.say(`warning: mb auth logout -p ${profile} failed: ${errorMessage(error)}`);
  }
}
