import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, constants, mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";

import { errorMessage, isFileNotFoundError } from "@metabase/client/errors";

import type { RunArgs } from "./args";
import { EXIT, type ExitCode, StageError } from "./exit";
import { childEnvironment } from "./handoff";
import { jvmEnvironment } from "./jvm-config";
import { importContent, setUp, waitUntilHealthy } from "./metabase";
import { describeExit, type ProcessExit, startCommand } from "./runtime/command";
import { createContentRepo, resolveCommit } from "./runtime/git";
import { type Jvm, readLog, startJvm } from "./runtime/jvm";

const RUN_DIR_PREFIX = "mb-env-";
const CONTENT_REPO = "content.git";
const TOKEN_VARIABLE = "MB_PREMIUM_EMBEDDING_TOKEN";
const TOKEN_PROPERTY = "mb.premium.embedding.token";
const ENCRYPTION_KEY_PROPERTY = "mb.encryption.secret.key";
const ENCRYPTION_KEY_BYTES = 32;
const LOG_TAIL_LINES = 40;
const REDACTED = "[redacted]";
const SHORT_COMMIT = 12;

export interface RunContext {
  args: RunArgs;
  cwd: string;
  env: NodeJS.ProcessEnv;
  signal: AbortSignal;
  status: (line: string) => void;
}

// The commit `--content git:<ref>` names.
interface Content {
  ref: string;
  commit: string;
}

// What the checks before boot settled.
interface Checked {
  java: string;
  jar: string;
  token: string | null;
  content: Content | null;
}

export async function run(context: RunContext): Promise<ExitCode> {
  const checked = await check(context);
  const runDir = await mkdtemp(join(tmpdir(), RUN_DIR_PREFIX));
  try {
    return await runIn(context, checked, runDir);
  } finally {
    await rm(runDir, { recursive: true, force: true });
  }
}

// The cheap checks run first: hashing the jar takes seconds.
async function check({ args, cwd, env }: RunContext): Promise<Checked> {
  const setToken = env[TOKEN_VARIABLE];
  const token = setToken === undefined || setToken === "" ? null : setToken;
  if (args.gitRef !== null && token === null) {
    throw new StageError(
      EXIT.check,
      `${TOKEN_VARIABLE} is not set: --content needs a license token with remote_sync`,
    );
  }
  const java = await findJava(env);
  const content =
    args.gitRef === null
      ? null
      : { ref: args.gitRef, commit: await resolveCommit(cwd, args.gitRef) };
  const jar = resolve(cwd, args.jar);
  await checkJar(jar, args.sha256);
  return { java, jar, token, content };
}

async function runIn(context: RunContext, checked: Checked, runDir: string): Promise<ExitCode> {
  const { args, signal, status } = context;
  const runId = basename(runDir).slice(RUN_DIR_PREFIX.length);
  const contentRepo = await prepareContent(context.cwd, checked.content, runDir);
  const secrets = jvmSecrets(checked.token);
  const bootStarted = performance.now();
  const jvm = await startJvm({
    java: checked.java,
    jar: checked.jar,
    runDir,
    env: jvmEnvironment({ runDir, home: homedir(), contentRepo, parent: context.env }),
    secrets,
  });
  status(`Metabase is starting (pid ${String(jvm.pid)}, run folder ${runDir})`);
  try {
    const url = await stage(EXIT.metabase, "Metabase did not boot", () =>
      waitUntilHealthy(jvm, args.bootTimeoutMs, signal),
    ).catch(async (error: unknown) => {
      if (!signal.aborted) {
        status(`the last lines of Metabase's log:\n${await logTail(jvm, secrets)}`);
      }
      throw error;
    });
    status(`Metabase is healthy at ${url} after ${seconds(bootStarted)}s`);
    const { admin, apiKey } = await stage(EXIT.setup, "setup failed", () => setUp(url, signal));
    status("set up an admin and an API key");
    if (checked.content !== null) {
      const { ref, commit } = checked.content;
      await stage(EXIT.import, "the import failed", () => importContent(admin));
      status(`imported git:${ref} (${commit.slice(0, SHORT_COMMIT)})`);
    }
    const env = childEnvironment(context.env, { url, apiKey, runId });
    status(`running ${[args.command, ...args.commandArgs].join(" ")}`);
    return await stage(EXIT.command, `could not run ${args.command}`, () =>
      runCommand(context, env, jvm),
    );
  } finally {
    await jvm.stop();
    status("stopped Metabase");
  }
}

// The run's own repository holding the commit, or null for a Metabase that starts empty.
async function prepareContent(
  source: string,
  content: Content | null,
  runDir: string,
): Promise<string | null> {
  if (content === null) {
    return null;
  }
  const repo = join(runDir, CONTENT_REPO);
  await createContentRepo(source, content.commit, repo);
  return repo;
}

// The command's exit, raced against the JVM dying and an interrupt, either of which stops it.
async function runCommand(
  { args, signal, status }: RunContext,
  env: NodeJS.ProcessEnv,
  jvm: Jvm,
): Promise<ExitCode> {
  const command = startCommand(args.command, args.commandArgs, env);
  const jvmDied = jvm.exited.then((exit): never => {
    throw new StageError(EXIT.metabase, `Metabase ${describeExit(exit)} while ${args.command} ran`);
  });
  let exit: ProcessExit;
  try {
    exit = await Promise.race([command.exited, jvmDied, interrupted(signal)]);
  } catch (error) {
    command.stop();
    // It is being stopped for the error rethrown below; how it ends adds nothing.
    await command.exited.then(
      () => undefined,
      () => undefined,
    );
    throw error;
  }
  status(`${args.command} ${describeExit(exit)}`);
  return exit.code === 0 ? EXIT.ok : EXIT.command;
}

function interrupted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

// Any failure inside a stage exits with that stage's code, unless it already names its own.
async function stage<T>(code: ExitCode, label: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StageError) {
      throw error;
    }
    throw new StageError(code, `${label}: ${errorMessage(error)}`, { cause: error });
  }
}

// `$JAVA_HOME/bin/java` first, as `actions/setup-java` and version managers set it, then `java` on
// `PATH`. The JVM's environment carries no `PATH`, so a version manager's shim would not resolve.
async function findJava(env: NodeJS.ProcessEnv): Promise<string> {
  const home = env["JAVA_HOME"];
  const path = env["PATH"];
  const candidates = [
    ...(home === undefined || home === "" ? [] : [join(home, "bin", "java")]),
    ...(path === undefined ? [] : path.split(delimiter).filter((dir) => dir !== "")).map((dir) =>
      join(dir, "java"),
    ),
  ];
  for (const candidate of candidates) {
    // As a shell's search does, a path that cannot be run holds no java.
    if (
      await access(candidate, constants.X_OK).then(
        () => true,
        () => false,
      )
    ) {
      return candidate;
    }
  }
  throw new StageError(EXIT.check, "no java: set JAVA_HOME or put java on PATH");
}

async function checkJar(jar: string, expected: string): Promise<void> {
  const hash = createHash("sha256");
  try {
    await pipeline(createReadStream(jar), hash);
  } catch (error) {
    if (isFileNotFoundError(error)) {
      throw new StageError(EXIT.check, `no jar at ${jar}`, { cause: error });
    }
    throw error;
  }
  const actual = hash.digest("hex");
  if (actual !== expected) {
    throw new StageError(EXIT.check, `${jar} has SHA-256 ${actual}, not ${expected}`);
  }
}

// A fresh encryption key per run, so the settings Metabase encrypts in its app database are
// unreadable once the run ends.
function jvmSecrets(token: string | null): Record<string, string> {
  const key = randomBytes(ENCRYPTION_KEY_BYTES).toString("base64");
  return token === null
    ? { [ENCRYPTION_KEY_PROPERTY]: key }
    : { [ENCRYPTION_KEY_PROPERTY]: key, [TOKEN_PROPERTY]: token };
}

async function logTail(jvm: Jvm, secrets: Readonly<Record<string, string>>): Promise<string> {
  const lines = (await readLog(jvm)).trimEnd().split("\n").slice(-LOG_TAIL_LINES).join("\n");
  return Object.values(secrets).reduce((text, secret) => text.replaceAll(secret, REDACTED), lines);
}

function seconds(since: number): string {
  return ((performance.now() - since) / 1_000).toFixed(1);
}
