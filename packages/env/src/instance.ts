import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { errorMessage, type MetabaseClient, parseJson } from "@metabase/client";
import { z } from "zod";

import type { MetabaseOptions } from "./args";
import { type Connection, connectionOf } from "./connection";
import {
  type Content,
  bootOnEmptyCommit,
  createContentRepo,
  describeContent,
  fillContentRepo,
  publishCommit,
  refreshContent,
  resolveContent,
} from "./content";
import { type Emit, redactingEmit } from "./events";
import {
  type Environment,
  forSecretManager,
  MB,
  mbEnv,
  RUN_MODE_VARIABLE,
  secretValues,
  TOKEN_VARIABLE,
  withoutSecrets,
} from "./handoff";
import { checkJar } from "./jar";
import { findJava } from "./java";
import { jvmEnvironment, jvmProperties } from "./jvm-config";
import {
  connectDatabase,
  importCommit,
  proveOwnership,
  setUp,
  waitForIdleRemoteSync,
  SYNC_SCHEDULE,
  waitHealthy,
} from "./metabase";
import { type Redactor, redactError, redactorFor } from "./redact";
import { type Jvm, startJvm } from "./runtime/jvm";
import { capture, findOnPath } from "./runtime/process";
import { describeSecretRef, resolveSecret } from "./secret-ref";
import { type ChildExit, describeExit, StageError } from "./stage";

const RUN_DIR_PREFIX = "mb-env-";
const CONTENT_REPO = "content.git";
const ENCRYPTION_KEY_BYTES = 32;
const LOG_TAIL_LINES = 30;
// Metabase logs each request at DEBUG, which would push the reason out of the tail.
const DEBUG_MARK = " DEBUG ";
const PROD_RUN_MODE = "prod";
// The fields of `mb auth status --json` mb-env reads: whether the profile exists, and the
// Metabase it points at.
export const ProfileStatus = z.object({ present: z.boolean(), url: z.string().nullable() });
// The one field of `mb auth logout --json` mb-env reads.
const ProfileCleared = z.object({ cleared: z.boolean() });
// How long an `mb` call made after the stop may take; the run's interrupt has fired by then.
const MB_CLEANUP_TIMEOUT_MS = 10_000;
// How long a failed setup or import waits for a JVM that is going down, so its death, not the
// request that noticed it, names the failure.
export const JVM_EXIT_GRACE_MS = 1_000;

export interface InstanceContext {
  options: MetabaseOptions;
  cwd: string;
  env: Environment;
  platform: NodeJS.Platform;
  // Where `fetch` puts a `--metabase` release's jar.
  cache: string;
  signal: AbortSignal;
  emit: Emit;
}

// What the checks before boot settled.
export interface Checked {
  java: string;
  jar: string;
  token: string | null;
  content: Content | null;
  connections: Connection[];
  // The variables `--db` read secrets from, which `<command>` does not get.
  secretVariables: string[];
}

// A profile to log out at the stop, and the Metabase it must still point at.
interface Saved {
  profile: string;
  url: string;
}

// The content's commit in the run's own repository.
interface Prepared {
  content: Content;
  repo: string;
  commit: string;
}

// Content as `--content` names it, and the commit of it Metabase imported.
export interface Loaded {
  content: string;
  commit: string;
}

// A booted, set-up Metabase holding the content, while `withInstance` lends it.
export interface Instance {
  url: string;
  // An admin API key.
  apiKey: string;
  jvm: Jvm;
  // Emits with every secret of the run masked.
  emit: Emit;
  // Loads the content again as its source names it now, and answers what it loaded. Null for a
  // Metabase that started empty.
  reloadContent: ((signal: AbortSignal) => Promise<Loaded>) | null;
  // Has `mb auth logout` remove the profile once Metabase is stopped, if it still points at this
  // Metabase: something may have written it during the instance's life.
  logOutAtStop(profile: string): void;
}

// The cheap checks run first: hashing the jar takes seconds, and a secret manager may ask the
// person to unlock it.
export async function checkInstance({
  options,
  cwd,
  env,
  platform,
  cache,
  signal,
}: InstanceContext): Promise<Checked> {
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
  const content =
    options.content === null ? null : await resolveContent(cwd, options.content, env, signal);
  const jar = await checkJar(options.jar, cwd, cache, signal);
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

// Boots Metabase, sets it up, connects the databases and loads the content, lends it to `use`, and
// stops it and deletes its folder however `use` ends. Everything after the checks emits and throws
// only redacted text: a database's secrets can come back in Metabase's errors and its log.
export async function withInstance<T>(
  context: InstanceContext,
  checked: Checked,
  use: (instance: Instance) => Promise<T>,
): Promise<T> {
  const encryptionKey = randomBytes(ENCRYPTION_KEY_BYTES).toString("base64");
  const redact = redactorFor([
    encryptionKey,
    ...secretValues(context.env),
    ...checked.connections.flatMap(({ secrets }) => secrets),
  ]);
  const redacting = { ...context, emit: redactingEmit(context.emit, redact) };
  try {
    return await boot(redacting, checked, encryptionKey, redact, use);
  } catch (error) {
    throw redactError(error, redact);
  }
}

async function boot<T>(
  context: InstanceContext,
  checked: Checked,
  encryptionKey: string,
  redact: Redactor,
  use: (instance: Instance) => Promise<T>,
): Promise<T> {
  const runDir = await mkdtemp(join(tmpdir(), RUN_DIR_PREFIX));
  const instanceId = randomUUID();
  const profiles: Saved[] = [];
  let jvm: Jvm | null = null;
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
    context.emit({ type: "env.jvm.start", pid: started.pid, run_dir: runDir });
    const url = await explained(started, redact, context.signal, async () => {
      const healthy = await waitHealthy(started, context.options.bootTimeoutMs, context.signal);
      await proveOwnership(healthy, instanceId, context.signal);
      return healthy;
    });
    context.emit({ type: "env.healthy", url });
    const { admin, apiKey } = await explained(started, redact, context.signal, async () => {
      const done = await setUp(url, context.signal);
      // Each database's first sync can take minutes, so the check runs before every database's
      // credentials go out, not once before the first.
      for (const connection of checked.connections) {
        ensureRunning(started, connection.input.name);
        await connectDatabase(done.admin, connection, {
          ...SYNC_SCHEDULE,
          signal: context.signal,
        });
        context.emit({ type: "env.connected", database: connection.input.name });
      }
      if (prepared !== null) {
        // The import 1.64 and 1.65 start as they boot must read the empty commit, not the content.
        await waitForIdleRemoteSync(done.admin, { ...SYNC_SCHEDULE, signal: context.signal });
        await publishCommit(prepared.repo, prepared.commit, runDir, context.env, context.signal);
        await importCommit(done.admin, prepared.commit, context.signal);
        context.emit({ type: "env.imported", ...loaded(prepared.content, prepared.commit) });
      }
      return done;
    });
    return await use({
      url,
      apiKey,
      jvm: started,
      emit: context.emit,
      reloadContent:
        prepared === null
          ? null
          : (signal) => reload(context, prepared, runDir, admin.with({ signal }), signal),
      logOutAtStop: (profile) => {
        profiles.push({ profile, url });
      },
    });
  } finally {
    await stop(jvm, runDir, context.emit);
    for (const saved of profiles) {
      await logOut(saved, context);
    }
  }
}

// A JVM that died after the port proof may have left its port to another listener, which must not
// get a database's credentials.
function ensureRunning(jvm: Jvm, database: string): void {
  const exit = jvm.exit();
  if (exit !== null) {
    throw new StageError(
      "metabase",
      `Metabase ${describeExit(exit)} before ${database} was connected`,
    );
  }
}

// The run's own repository holding the content, its branch on an empty commit until setup is done,
// or null for a Metabase that starts empty.
async function prepareContent(
  { env, emit, signal }: InstanceContext,
  content: Content | null,
  runDir: string,
): Promise<Prepared | null> {
  if (content === null) {
    return null;
  }
  const repo = join(runDir, CONTENT_REPO);
  const commit = await createContentRepo(content, runDir, repo, env, signal);
  if (content.kind === "file") {
    emit({ type: "env.snapshotted", content: describeContent(content), commit });
  }
  await bootOnEmptyCommit(repo, runDir, env, signal);
  return { content, repo, commit };
}

// The content as its source names it now, in the run's repository and imported. A failure leaves
// Metabase holding what it held.
async function reload(
  { env }: InstanceContext,
  prepared: Prepared,
  runDir: string,
  admin: MetabaseClient,
  signal: AbortSignal,
): Promise<Loaded> {
  const content = await refreshContent(prepared.content, env, signal);
  // A reload asked for as the stop began copies nothing into a repository about to be deleted.
  signal.throwIfAborted();
  const commit = await fillContentRepo(content, runDir, prepared.repo, env, signal);
  await importCommit(admin, commit, signal);
  return loaded(content, commit);
}

function loaded(content: Content, commit: string): Loaded {
  return { content: describeContent(content), commit };
}

// A run mode other than `prod` lets a staging token work, and opens `/api/testing` without
// sign-in on loopback.
function warnOnRunMode({ env, emit }: InstanceContext): void {
  const runMode = env[RUN_MODE_VARIABLE];
  if (runMode !== undefined && runMode !== "" && runMode !== PROD_RUN_MODE) {
    emit({
      type: "env.warning",
      message: `${RUN_MODE_VARIABLE}=${runMode} opens /api/testing without sign-in on loopback`,
    });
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

// How the JVM ended, once it has or `ms` has passed, or null while it still runs.
export async function exitWithin(jvm: Jvm, ms: number): Promise<ChildExit | null> {
  if (jvm.exit() === null) {
    await Promise.race([jvm.exited, once(AbortSignal.timeout(ms), "abort")]);
  }
  return jvm.exit();
}

async function logTail(jvm: Jvm, redact: Redactor): Promise<string> {
  const lines = (await jvm.readLog()).split("\n").filter((line) => !line.includes(DEBUG_MARK));
  return redact(lines.slice(-LOG_TAIL_LINES).join("\n"));
}

// The folder goes before the logouts, which run `mb` and could outlast a second interrupt.
async function stop(jvm: Jvm | null, runDir: string, emit: Emit): Promise<void> {
  if (jvm !== null) {
    await jvm.stop();
  }
  await rm(runDir, { recursive: true, force: true });
  emit({ type: "env.stopped", run_dir: runDir, stopped_jvm: jvm !== null });
}

// Only a profile that still points at this Metabase is logged out: another `up`, or the person, may
// have saved one of the same name for another server meanwhile, and a logout would revoke its key.
// It runs after the stop, so a time limit bounds it, not the run's interrupt.
async function logOut({ profile, url }: Saved, { cwd, env, emit }: InstanceContext): Promise<void> {
  const mb = await findOnPath(MB, env["PATH"]);
  if (mb === null) {
    return;
  }
  const limits = { timeoutMs: MB_CLEANUP_TIMEOUT_MS };
  try {
    const status = parseJson(
      await capture(mb, ["auth", "status", "-p", profile, "--json"], cwd, mbEnv(env), limits),
      ProfileStatus,
    );
    if (!status.present) {
      return;
    }
    if (status.url !== url) {
      emit({
        type: "env.warning",
        message: `left the mb profile ${profile} alone: it points at ${String(status.url)}, not ${url}`,
      });
      return;
    }
    const said = await capture(
      mb,
      ["auth", "logout", "-p", profile, "--yes", "--json"],
      cwd,
      mbEnv(env),
      limits,
    );
    if (parseJson(said, ProfileCleared).cleared) {
      emit({ type: "env.profile.removed", profile });
    }
  } catch (error) {
    emit({
      type: "env.warning",
      message: `could not log out the mb profile ${profile}: ${errorMessage(error)}`,
    });
  }
}
