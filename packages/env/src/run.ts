import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";

import { errorMessage, isFileNotFoundError } from "@metabase/client";

import type { RunOptions } from "./args";
import { type Connection, connectionOf } from "./connection";
import { type Content, createContentRepo, describeContent, resolveContent } from "./content";
import {
  childEnv,
  type Environment,
  forSecretManager,
  RUN_MODE_VARIABLE,
  runProfile,
  secretValues,
  TOKEN_VARIABLE,
  withoutSecrets,
} from "./handoff";
import { jvmEnvironment, jvmProperties } from "./jvm-config";
import {
  connectDatabases,
  importCommit,
  proveOwnership,
  setUp,
  SYNC_SCHEDULE,
  waitHealthy,
} from "./metabase";
import { type Redactor, redactError, redactorFor } from "./redact";
import { javaBinary, type Jvm, startJvm } from "./runtime/jvm";
import { capture, findOnPath, isErrno, isExecutable, startCommand } from "./runtime/process";
import { describeSecretRef, resolveSecret } from "./secret-ref";
import { type ChildExit, commandExitCode, describeExit, EXIT_CODES, StageError } from "./stage";

const RUN_DIR_PREFIX = "mb-env-";
const CONTENT_REPO = "content.git";
const RUN_ID_BYTES = 4;
const ENCRYPTION_KEY_BYTES = 32;
const LOG_TAIL_LINES = 30;
// Metabase logs each request at DEBUG, which would push the reason out of the tail.
const DEBUG_MARK = " DEBUG ";
const SHORT_COMMIT = 12;
const PROD_RUN_MODE = "prod";
// How long a failed setup or import waits for a JVM that is going down, so its death, not the
// request that noticed it, names the failure.
const JVM_EXIT_GRACE_MS = 1_000;
// How long an interrupted or orphaned `<command>` may take to end on SIGTERM before SIGKILL.
const COMMAND_STOP_GRACE_MS = 10_000;
const LOGOUT_TIMEOUT_MS = 10_000;

interface RunContext {
  options: RunOptions;
  cwd: string;
  env: Environment;
  platform: NodeJS.Platform;
  signal: AbortSignal;
  say(line: string): void;
}

// What the checks before boot settled.
interface Checked {
  java: string;
  jar: string;
  token: string | null;
  content: Content | null;
  connections: Connection[];
  // The variables `--db` read secrets from, which `<command>` does not get.
  secretVariables: string[];
}

// The content's commit in the run's own repository.
interface Prepared {
  repo: string;
  commit: string;
  // `git:<ref>` or `file:<path>`, as the person named it.
  source: string;
}

// Everything after the checks says and throws only redacted text: a database's secrets can come
// back in Metabase's errors and its log.
export async function run(context: RunContext): Promise<number> {
  const checked = await check(context);
  const encryptionKey = randomBytes(ENCRYPTION_KEY_BYTES).toString("base64");
  const redact = redactorFor([
    encryptionKey,
    ...secretValues(context.env),
    ...checked.connections.flatMap(({ secrets }) => secrets),
  ]);
  const redacting = { ...context, say: (line: string) => context.say(redact(line)) };
  try {
    return await boot(redacting, checked, encryptionKey, redact);
  } catch (error) {
    throw redactError(error, redact);
  }
}

async function boot(
  context: RunContext,
  checked: Checked,
  encryptionKey: string,
  redact: Redactor,
): Promise<number> {
  const runDir = await mkdtemp(join(tmpdir(), RUN_DIR_PREFIX));
  const runId = randomBytes(RUN_ID_BYTES).toString("hex");
  const instanceId = randomUUID();
  let jvm: Jvm | null = null;
  let handoff: Environment | null = null;
  try {
    const prepared = await prepareContent(context, checked.content, runDir);
    const properties = jvmProperties({
      token: checked.token,
      encryptionKey,
      instanceId,
      contentRepo: prepared?.repo ?? null,
    });
    warnOnRunMode(context);
    // A Ctrl-C during the checks or the copy boots nothing.
    context.signal.throwIfAborted();
    const started = await startJvm({
      java: checked.java,
      jar: checked.jar,
      runDir,
      env: jvmEnvironment(runDir, homeOf(context.env), context.env),
      properties,
    });
    jvm = started;
    context.say(`Metabase is starting (pid ${String(started.pid)}, run folder ${runDir})`);
    const url = await explained(started, redact, context.signal, async () => {
      const healthy = await waitHealthy(started, context.options.bootTimeoutMs, context.signal);
      await proveOwnership(healthy, instanceId, context.signal);
      return healthy;
    });
    context.say(`Metabase is healthy at ${url}, and it is the one mb-env started`);
    const { apiKey } = await explained(started, redact, context.signal, async () => {
      const done = await setUp(url, context.signal);
      ensureRunning(started);
      await connectDatabases(done.admin, checked.connections, {
        ...SYNC_SCHEDULE,
        signal: context.signal,
      });
      for (const { input } of checked.connections) {
        context.say(`connected ${input.name}`);
      }
      if (prepared !== null) {
        await importCommit(done.admin, prepared.commit, context.signal);
        context.say(`imported ${prepared.source} (${prepared.commit.slice(0, SHORT_COMMIT)})`);
      }
      return done;
    });
    handoff = childEnv(context.env, {
      url,
      apiKey,
      runId,
      secretVariables: checked.secretVariables,
    });
    context.say(`running ${[context.options.command, ...context.options.commandArgs].join(" ")}`);
    return await runCommand(context, handoff, started);
  } finally {
    await stop(jvm, runDir, handoff, runProfile(runId), context);
  }
}

// A JVM that died after the port proof may have left its port to another listener, which must not
// get a database's credentials.
function ensureRunning(jvm: Jvm): void {
  const exit = jvm.exit();
  if (exit !== null) {
    throw new StageError(
      "metabase",
      `Metabase ${describeExit(exit)} before its databases were connected`,
    );
  }
}

// The cheap checks run first: hashing the jar takes seconds, and a secret manager may ask the
// person to unlock it.
async function check({ options, cwd, env, platform, signal }: RunContext): Promise<Checked> {
  const setToken = env[TOKEN_VARIABLE];
  const token = setToken === undefined || setToken === "" ? null : setToken;
  if (options.content !== null && token === null) {
    throw new StageError(
      "check",
      `${TOKEN_VARIABLE} is not set; --content needs an Enterprise license token with remote sync`,
    );
  }
  const callerEnv = withoutSecrets(env);
  const java = await findJava(cwd, callerEnv, signal);
  await findCommand(options.command, cwd, env["PATH"]);
  const content =
    options.content === null ? null : await resolveContent(cwd, options.content, env, signal);
  const jar = resolve(cwd, options.jar);
  const actual = await sha256Of(jar);
  if (actual !== options.sha256) {
    throw new StageError("check", `${jar} has SHA-256 ${actual}, not ${options.sha256}`);
  }
  const connections: Connection[] = [];
  for (const { name, ref } of options.databases) {
    const url = await resolveSecret(ref, { cwd, env: forSecretManager(env), platform, signal });
    connections.push(connectionOf(name, url, describeSecretRef(ref)));
  }
  const secretVariables = options.databases.flatMap(({ ref }) =>
    ref.kind === "env" ? [ref.variable] : [],
  );
  return { java, jar, token, content, connections, secretVariables };
}

// `$JAVA_HOME/bin/java` first, as `actions/setup-java` and version managers set it, then `java` on
// `PATH`, run once in the caller's environment to name the binary it is: the JVM's own environment
// carries no `PATH`, in which a version manager's shim would not resolve.
async function findJava(cwd: string, env: Environment, signal: AbortSignal): Promise<string> {
  const home = env["JAVA_HOME"];
  const fromHome =
    home !== undefined && home !== "" && (await isExecutable(join(home, "bin", "java")))
      ? join(home, "bin", "java")
      : null;
  const java = fromHome ?? (await findOnPath("java", env["PATH"]));
  if (java === null) {
    throw new StageError("check", "no java: set JAVA_HOME or put java on PATH");
  }
  const binary = await javaBinary(java, cwd, env, signal);
  if (binary === null) {
    throw new StageError("check", `${java} does not run, or names no java.home`);
  }
  return binary;
}

// Checked before the boot, so a mistyped command costs no Metabase.
async function findCommand(command: string, cwd: string, path: string | undefined): Promise<void> {
  if (command.includes("/")) {
    if (!(await isExecutable(resolve(cwd, command)))) {
      throw new StageError("check", `no executable at ${command}`);
    }
    return;
  }
  if ((await findOnPath(command, path)) === null) {
    throw new StageError("check", `no ${command} on PATH`);
  }
}

async function sha256Of(jar: string): Promise<string> {
  const hash = createHash("sha256");
  try {
    await pipeline(createReadStream(jar), hash);
  } catch (error) {
    const unreadable = ["EISDIR", "EACCES", "ENOTDIR"].some((code) => isErrno(error, code));
    if (isFileNotFoundError(error) || unreadable) {
      throw new StageError("check", `cannot read a jar at ${jar}: ${errorMessage(error)}`, {
        cause: error,
      });
    }
    throw error;
  }
  return hash.digest("hex");
}

// The run's own repository holding the content, or null for a Metabase that starts empty.
async function prepareContent(
  { env, say, signal }: RunContext,
  content: Content | null,
  runDir: string,
): Promise<Prepared | null> {
  if (content === null) {
    return null;
  }
  const repo = join(runDir, CONTENT_REPO);
  const commit = await createContentRepo(content, runDir, repo, env, signal);
  const source = describeContent(content);
  if (content.kind === "file") {
    say(`snapshotted ${source} as ${commit.slice(0, SHORT_COMMIT)}`);
  }
  return { repo, commit, source };
}

// A run mode other than `prod` lets a staging token work, and opens `/api/testing` without
// sign-in on loopback.
function warnOnRunMode({ env, say }: RunContext): void {
  const runMode = env[RUN_MODE_VARIABLE];
  if (runMode !== undefined && runMode !== "" && runMode !== PROD_RUN_MODE) {
    say(`warning: ${RUN_MODE_VARIABLE}=${runMode} opens /api/testing without sign-in on loopback`);
  }
}

// The caller's home, where the JVM looks for nothing but the person's own settings.
function homeOf(env: Environment): string {
  const home = env["HOME"];
  return home === undefined || home === "" ? homedir() : home;
}

// A failed stage names Metabase's own reason, which is in its log, and the run folder's deletion
// would take the log with it. A JVM that died meanwhile is the reason, whatever the request that
// noticed said.
async function explained<T>(
  jvm: Jvm,
  redact: Redactor,
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (signal.aborted || !(error instanceof StageError)) {
      throw error;
    }
    const exit = error.stage === "metabase" ? null : await exitWithin(jvm, JVM_EXIT_GRACE_MS);
    const tail = await logTail(jvm, redact);
    if (exit !== null) {
      throw new StageError(
        "metabase",
        `Metabase ${describeExit(exit)} during ${error.stage}\nMetabase's log ends:\n${tail}`,
        { cause: error },
      );
    }
    // Metabase's answer, quoted in the message, may echo a value it was given.
    const message = redact(error.message);
    throw new StageError(error.stage, `${message}\nMetabase's log ends:\n${tail}`, {
      cause: error,
    });
  }
}

async function exitWithin(jvm: Jvm, ms: number): Promise<ChildExit | null> {
  if (jvm.exit() === null) {
    await Promise.race([jvm.exited, once(AbortSignal.timeout(ms), "abort")]);
  }
  return jvm.exit();
}

async function logTail(jvm: Jvm, redact: Redactor): Promise<string> {
  const lines = (await jvm.readLog()).split("\n").filter((line) => !line.includes(DEBUG_MARK));
  return redact(lines.slice(-LOG_TAIL_LINES).join("\n"));
}

// The command's exit. The JVM dying stops it and fails the run; an interrupt stops it and wins
// over however it then ended, since a Ctrl-C reaches it and `mb-env` alike.
async function runCommand(
  { options, signal, say }: RunContext,
  env: Environment,
  jvm: Jvm,
): Promise<number> {
  signal.throwIfAborted();
  const command = startCommand(options.command, options.commandArgs, env, COMMAND_STOP_GRACE_MS);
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
  // A command that fails because the JVM died may exit before mb-env hears of the death.
  const jvmExit = exit.code === 0 ? jvm.exit() : await exitWithin(jvm, JVM_EXIT_GRACE_MS);
  if (jvmExit !== null) {
    throw new StageError(
      "metabase",
      `Metabase ${describeExit(jvmExit)} while ${options.command} ran`,
    );
  }
  say(`${options.command} ${describeExit(exit)}`);
  return commandExitCode(exit);
}

// The folder goes before the logout, which runs `mb` and could outlast a second interrupt.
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
  await rm(runDir, { recursive: true, force: true });
  say(jvm === null ? `deleted ${runDir}` : `stopped Metabase and deleted ${runDir}`);
  if (handoff !== null) {
    await logOut(handoff, profile, env, say);
  }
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
    // A bounded wait, not the run's signal: the logout runs after an interrupt too.
    await capture(mb, ["auth", "logout", "-p", profile, "--yes"], tmpdir(), handoff, {
      timeoutMs: LOGOUT_TIMEOUT_MS,
    });
  } catch (error) {
    say(`warning: mb auth logout -p ${profile} failed: ${errorMessage(error)}`);
  }
}
