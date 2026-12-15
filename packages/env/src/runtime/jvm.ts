import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, open, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { Environment } from "../handoff";
import { optionsFile, PORT_LOG_CONFIG } from "../jvm-config";
import type { ChildExit } from "../stage";

import { captureOutput, isErrno, ProcessFailure, signalGroup } from "./process";

const BASH = "/bin/bash";
// Bash reads ~/.bashrc when its stdin is a socket, as Node's pipe is, taking it for a remote shell;
// that file could add to the environment the JVM is meant to get from scratch.
const BASH_NO_RC = "--norc";
const LIFELINE_POLL_SECONDS = 1;
// macOS has no parent-death signal, so a lifeline in the JVM's process group polls mb-env's pid
// ($1). Once mb-env is gone, even after `kill -9`, it kills the JVM ($2), waits for it to go, and
// deletes the run folder ($3), whose state nobody will read. It ends by itself once the JVM is gone.
// It ignores the SIGTERM mb-env's stop sends the group, so a second Ctrl-C that ends mb-env during
// the stop still leaves it to clean up; the stop's SIGKILL still reaches it.
const LIFELINE = `trap "" TERM; while kill -0 "$2"; do if ! kill -0 "$1"; then kill -KILL "$2"; while kill -0 "$2"; do /bin/sleep ${String(LIFELINE_POLL_SECONDS)}; done; /bin/rm -rf -- "$3"; exit 0; fi; /bin/sleep ${String(LIFELINE_POLL_SECONDS)}; done`;
// The Java launcher reads more options from its stdin (`@/dev/stdin`), so the secrets in them reach
// neither its command line nor its environment. Linux refuses to open Node's socket pair as
// /dev/stdin, so cat copies it into a real pipe. The JVM takes the shell's pid by `exec`.
const RELAY = `owner=$1; run=$2; shift 2; ( exec ${BASH} ${BASH_NO_RC} -c '${LIFELINE}' mb-env-lifeline "$owner" "$$" "$run" </dev/null >/dev/null 2>&1 ) & exec "$@" < <(exec /bin/cat)`;
// Without perf data, attach or a crash file, the secrets in the system properties never reach
// hsperfdata, jcmd or hs_err_pid<pid>.log.
const JVM_OPTIONS = [
  "-Djava.awt.headless=true",
  "-XX:+ExitOnOutOfMemoryError",
  "-XX:-UsePerfData",
  "-XX:+DisableAttachMechanism",
  "-XX:ErrorFile=/dev/null",
];
const STDIN_OPTIONS = "@/dev/stdin";
const LOG_FILE = "metabase.log";
const LOG_FILE_MODE = 0o600;
const LOG_CONFIG_FILE = "log4j2-port.xml";
const TMP_DIR = "tmp";
const STOP_GRACE_MS = 30_000;
// PROBE (temporary): what each JVM did, and when.
export const probeTrace: string[] = [];
const probeStart = Date.now();
export function probe(event: string): void {
  probeTrace.push(`${String(Date.now() - probeStart)} ${event}`);
}
const SHOW_PROPERTIES = ["-XshowSettings:properties", "-version"];
const JAVA_HOME_LINE = /^\s*java\.home = (.+)$/m;

interface JvmLaunch {
  java: string;
  jar: string;
  runDir: string;
  // Built from scratch: the JVM inherits nothing from mb-env's environment.
  env: Record<string, string>;
  // System properties, sent on stdin.
  properties: Readonly<Record<string, string>>;
}

// The JVM the caller's `java` runs, or null when it does not run. A version manager's shim resolves
// only in the caller's environment and directory, where a `.tool-versions` or `.mise.toml` may pin
// a JDK, and the JVM itself gets neither, so the launch runs the binary the shim names as
// `java.home`.
export async function javaBinary(
  java: string,
  cwd: string,
  env: Environment,
  signal: AbortSignal,
): Promise<string | null> {
  try {
    const { stderr } = await captureOutput(java, SHOW_PROPERTIES, cwd, env, { signal });
    const home = JAVA_HOME_LINE.exec(stderr)?.[1];
    return home === undefined ? null : join(home.trim(), "bin", "java");
  } catch (error) {
    if (error instanceof ProcessFailure || isErrno(error, "ENOENT") || isErrno(error, "EACCES")) {
      return null;
    }
    throw error;
  }
}

export interface Jvm {
  pid: number;
  exited: Promise<ChildExit>;
  // How the JVM ended, or null while it runs.
  exit(): ChildExit | null;
  readLog(): Promise<string>;
  // SIGTERM to its process group, then SIGKILL once the grace period runs out.
  stop(): Promise<void>;
}

// Detached into a process group of its own, so the terminal's Ctrl-C reaches mb-env, which stops
// the JVM itself, and a signal to the group reaches the JVM and its lifeline alike. It runs in the
// run folder, which mb-env made, so its working directory holds nothing another program wrote.
export async function startJvm(launch: JvmLaunch): Promise<Jvm> {
  const log = join(launch.runDir, LOG_FILE);
  const logConfig = join(launch.runDir, LOG_CONFIG_FILE);
  const tmp = join(launch.runDir, TMP_DIR);
  await mkdir(tmp);
  await writeFile(logConfig, PORT_LOG_CONFIG);
  const args = [
    String(process.pid),
    launch.runDir,
    launch.java,
    ...JVM_OPTIONS,
    `-Dlog4j2.configurationFile=classpath:log4j2.xml,${pathToFileURL(logConfig).href}`,
    STDIN_OPTIONS,
    `-Djava.io.tmpdir=${tmp}`,
    "-jar",
    launch.jar,
  ];
  const output = await open(log, "a", LOG_FILE_MODE);
  let spawned: ChildProcess;
  try {
    spawned = spawn(BASH, [BASH_NO_RC, "-c", RELAY, "mb-env-jvm", ...args], {
      cwd: launch.runDir,
      env: launch.env,
      detached: true,
      stdio: ["pipe", output.fd, output.fd],
    });
  } finally {
    await output.close();
  }
  const child = spawned;
  probe(`spawn pid=${String(child.pid)}`);
  let ended: ChildExit | null = null;
  const exited = new Promise<ChildExit>((resolve, reject) => {
    child.once("exit", (code, signal) => {
      probe(`exit pid=${String(child.pid)} code=${String(code)} signal=${String(signal)}`);
      ended = { code, signal };
      resolve(ended);
    });
    child.once("close", (code, signal) => {
      probe(`close pid=${String(child.pid)} code=${String(code)} signal=${String(signal)}`);
    });
    child.once("error", reject);
  });
  const { pid: spawnedPid, stdin } = child;
  if (spawnedPid === undefined || stdin === null) {
    await exited;
    throw new Error(`could not start ${BASH}`);
  }
  const pid = spawnedPid;
  // A JVM that exits before it reads its options closes the pipe; its exit says why.
  stdin.on("finish", () => probe(`stdin finish pid=${String(pid)}`));
  stdin.on("close", () => probe(`stdin close pid=${String(pid)}`));
  stdin.on("error", (error) => {
    probe(`stdin error pid=${String(pid)} ${String(error)}`);
    if (!isErrno(error, "EPIPE")) {
      throw error;
    }
  });
  stdin.end(optionsFile(launch.properties));

  async function stop(): Promise<void> {
    if (ended !== null) {
      return;
    }
    signalGroup(pid, "SIGTERM");
    await Promise.race([exited, once(AbortSignal.timeout(STOP_GRACE_MS), "abort")]);
    if (ended === null) {
      signalGroup(pid, "SIGKILL");
      await exited;
    }
  }

  return { pid, exited, exit: () => ended, readLog: () => readFile(log, "utf8"), stop };
}
