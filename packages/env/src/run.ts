import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";

import { errorMessage, isFileNotFoundError } from "@metabase/client";

import type { RunOptions } from "./args";
import { type Content, createContentRepo, resolveContent } from "./content";
import { childEnv, type Environment, runProfile, TOKEN_VARIABLE } from "./handoff";
import { jvmEnvironment, jvmProperties } from "./jvm-config";
import { importCommit, setUp, waitHealthy } from "./metabase";
import { type Jvm, startJvm } from "./runtime/jvm";
import { capture, findOnPath, isErrno, isExecutable, startCommand } from "./runtime/process";
import { type ChildExit, commandExitCode, describeExit, EXIT_CODES, StageError } from "./stage";

const RUN_DIR_PREFIX = "mb-env-";
const CONTENT_REPO = "content.git";
const RUN_ID_BYTES = 4;
const ENCRYPTION_KEY_BYTES = 32;
const LOG_TAIL_LINES = 30;
// Metabase logs each request at DEBUG, which would push the reason out of the tail.
const DEBUG_MARK = " DEBUG ";
const REDACTED = "<redacted>";
const SHORT_COMMIT = 12;
const PROD_RUN_MODE = "prod";

export interface RunContext {
  options: RunOptions;
  cwd: string;
  env: Environment;
  signal: AbortSignal;
  say(line: string): void;
}

// What the checks before boot settled.
interface Checked {
  java: string;
  jar: string;
  token: string | null;
  content: Content | null;
}

export async function run(context: RunContext): Promise<number> {
  const checked = await check(context);
  const runDir = await mkdtemp(join(tmpdir(), RUN_DIR_PREFIX));
  const runId = randomBytes(RUN_ID_BYTES).toString("hex");
  let jvm: Jvm | null = null;
  let handoff: Environment | null = null;
  try {
    const contentRepo = await prepareContent(context, checked.content, runDir);
    const encryptionKey = randomBytes(ENCRYPTION_KEY_BYTES).toString("base64");
    const properties = jvmProperties({ token: checked.token, encryptionKey, contentRepo });
    const secrets = checked.token === null ? [encryptionKey] : [encryptionKey, checked.token];
    warnOnRunMode(context);
    const started = await startJvm({
      java: checked.java,
      jar: checked.jar,
      runDir,
      env: jvmEnvironment(runDir, homedir(), context.env),
      properties,
    });
    jvm = started;
    context.say(`Metabase is starting (pid ${String(started.pid)}, run folder ${runDir})`);
    const url = await explained(started, secrets, context.signal, () =>
      waitHealthy(started, context.options.bootTimeoutMs, context.signal),
    );
    context.say(`Metabase is healthy at ${url}`);
    const { apiKey } = await explained(started, secrets, context.signal, async () => {
      const done = await setUp(url, context.signal);
      if (checked.content !== null) {
        const { ref, commit } = checked.content;
        await importCommit(done.admin, commit, context.signal);
        context.say(`imported git:${ref} (${commit.slice(0, SHORT_COMMIT)})`);
      }
      return done;
    });
    handoff = childEnv(context.env, { url, apiKey, runId });
    context.say(`running ${[context.options.command, ...context.options.commandArgs].join(" ")}`);
    return await runCommand(context, handoff, started);
  } finally {
    await stop(jvm, runDir, handoff, runProfile(runId), context);
  }
}

// The cheap checks run first: hashing the jar takes seconds.
async function check({ options, cwd, env }: RunContext): Promise<Checked> {
  const setToken = env[TOKEN_VARIABLE];
  const token = setToken === undefined || setToken === "" ? null : setToken;
  if (options.contentRef !== null && token === null) {
    throw new StageError(
      "check",
      `${TOKEN_VARIABLE} is not set; --content needs an Enterprise license token with remote sync`,
    );
  }
  const java = await findJava(env);
  const content =
    options.contentRef === null ? null : await resolveContent(cwd, options.contentRef, env);
  const jar = resolve(cwd, options.jar);
  const actual = await sha256Of(jar);
  if (actual !== options.sha256) {
    throw new StageError("check", `${jar} has SHA-256 ${actual}, not ${options.sha256}`);
  }
  return { java, jar, token, content };
}

// `$JAVA_HOME/bin/java` first, as `actions/setup-java` and version managers set it, then `java` on
// `PATH`. The JVM's environment carries no `PATH`, so a version manager's shim would not resolve.
async function findJava(env: Environment): Promise<string> {
  const home = env["JAVA_HOME"];
  if (home !== undefined && home !== "") {
    const java = join(home, "bin", "java");
    if (await isExecutable(java)) {
      return java;
    }
  }
  const java = await findOnPath("java", env["PATH"]);
  if (java === null) {
    throw new StageError("check", "no java: set JAVA_HOME or put java on PATH");
  }
  return java;
}

async function sha256Of(jar: string): Promise<string> {
  const hash = createHash("sha256");
  try {
    await pipeline(createReadStream(jar), hash);
  } catch (error) {
    if (isFileNotFoundError(error) || isErrno(error, "EISDIR")) {
      throw new StageError("check", `no jar at ${jar}`, { cause: error });
    }
    throw error;
  }
  return hash.digest("hex");
}

// The run's own repository holding the commit, or null for a Metabase that starts empty.
async function prepareContent(
  { cwd, env }: RunContext,
  content: Content | null,
  runDir: string,
): Promise<string | null> {
  if (content === null) {
    return null;
  }
  const repo = join(runDir, CONTENT_REPO);
  await createContentRepo(cwd, content.commit, repo, env);
  return repo;
}

// A run mode other than `prod` lets a staging token work, and opens `/api/testing` without
// sign-in on loopback.
function warnOnRunMode({ env, say }: RunContext): void {
  const runMode = env["MB_RUN_MODE"];
  if (runMode !== undefined && runMode !== "" && runMode !== PROD_RUN_MODE) {
    say(`warning: MB_RUN_MODE=${runMode} opens /api/testing without sign-in on loopback`);
  }
}

// A failed stage names Metabase's own reason, which is in its log, and the run folder's deletion
// would take the log with it.
async function explained<T>(
  jvm: Jvm,
  secrets: readonly string[],
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (signal.aborted || !(error instanceof StageError)) {
      throw error;
    }
    const tail = await logTail(jvm, secrets);
    throw new StageError(error.stage, `${error.message}\nMetabase's log ends:\n${tail}`, {
      cause: error,
    });
  }
}

async function logTail(jvm: Jvm, secrets: readonly string[]): Promise<string> {
  const lines = (await jvm.readLog()).split("\n").filter((line) => !line.includes(DEBUG_MARK));
  const tail = lines.slice(-LOG_TAIL_LINES).join("\n");
  return secrets.reduce((text, secret) => text.replaceAll(secret, REDACTED), tail);
}

// The command's exit. The JVM dying stops it and fails the run; an interrupt stops it and wins
// over however it then ended, since a Ctrl-C reaches it and `mb-env` alike.
async function runCommand(
  { options, signal, say }: RunContext,
  env: Environment,
  jvm: Jvm,
): Promise<number> {
  signal.throwIfAborted();
  const command = startCommand(options.command, options.commandArgs, env);
  const stopCommand = (): void => command.terminate();
  signal.addEventListener("abort", stopCommand, { once: true });
  void jvm.exited.then(stopCommand, stopCommand);
  let exit: ChildExit;
  try {
    exit = await command.exited;
  } catch (error) {
    signal.throwIfAborted();
    // A command that cannot start (ENOENT, EACCES) failed as surely as one that exits 1.
    say(`could not start ${options.command}: ${errorMessage(error)}`);
    return EXIT_CODES.command;
  } finally {
    signal.removeEventListener("abort", stopCommand);
  }
  signal.throwIfAborted();
  const jvmExit = jvm.exit();
  if (jvmExit !== null) {
    throw new StageError(
      "metabase",
      `Metabase ${describeExit(jvmExit)} while ${options.command} ran`,
    );
  }
  say(`${options.command} ${describeExit(exit)}`);
  return commandExitCode(exit);
}

async function stop(
  jvm: Jvm | null,
  runDir: string,
  handoff: Environment | null,
  profile: string,
  { env, say }: RunContext,
): Promise<void> {
  if (jvm !== null) {
    await jvm.stop();
  }
  if (handoff !== null) {
    await logOut(handoff, profile, env, say);
  }
  await rm(runDir, { recursive: true, force: true });
  say(`stopped Metabase and deleted ${runDir}`);
}

// A login inside `<command>` wrote this profile; a logout of an absent one changes nothing.
async function logOut(
  handoff: Environment,
  profile: string,
  env: Environment,
  say: (line: string) => void,
): Promise<void> {
  const mb = await findOnPath("mb", env["PATH"]);
  if (mb === null) {
    return;
  }
  try {
    await capture(mb, ["auth", "logout", "-p", profile, "--yes"], tmpdir(), handoff);
  } catch (error) {
    say(`warning: mb auth logout -p ${profile} failed: ${errorMessage(error)}`);
  }
}
