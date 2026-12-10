import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, open, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { optionsFile, PORT_LOG_CONFIG } from "../jvm-config";

import type { ProcessExit } from "./command";

const BASH = "/bin/bash";
// Without perf data, attach or a crash file, the system properties that hold the JVM's secrets
// never reach `hsperfdata`, `jcmd` or `hs_err_pid<pid>.log`.
const JVM_OPTIONS = [
  "-Djava.awt.headless=true",
  "-XX:+ExitOnOutOfMemoryError",
  "-XX:-UsePerfData",
  "-XX:+DisableAttachMechanism",
  "-XX:ErrorFile=/dev/null",
];
// The Java launcher reads more options from this file, its stdin, so the secrets in them reach
// neither its command line nor its environment, where every process of the user can read them.
const STDIN_OPTIONS = "@/dev/stdin";
const LIFELINE_POLL_SECONDS = 1;
// Node has no parent-death signal and macOS has none at all, so a lifeline in the JVM's process
// group polls `mb-env` ($1) and, once it is gone, stops the JVM ($2) and deletes the run folder
// ($4). It ignores the SIGTERM it sends its own group, and exits once the JVM is gone.
const LIFELINE =
  'trap "" TERM; while kill -0 "$2"; do if ! kill -0 "$1"; then kill -TERM -- "-$2"; while kill -0 "$2"; do /bin/sleep "$3"; done; /bin/rm -rf -- "$4"; exit 0; fi; /bin/sleep "$3"; done';
// Node hands a child its stdin as a socket pair, which Linux refuses to open as `/dev/stdin`. So
// bash copies it into a real pipe and then becomes the JVM, keeping the pid and the process group.
// First it starts the lifeline with `mb-env`'s pid ($0), its own pid, the JVM's to be, and the run
// folder ($1).
const STDIN_RELAY = `( exec ${BASH} -c '${LIFELINE}' mb-env-lifeline "$0" "$$" ${String(LIFELINE_POLL_SECONDS)} "$1" </dev/null >/dev/null 2>&1 ) & shift; exec "$@" < <(exec /bin/cat)`;
const LOG_FILE = "metabase.log";
const LOG_CONFIG_FILE = "log4j2-port.xml";
const TMP_DIR = "tmp";
const STOP_GRACE_MS = 30_000;
const GONE_GROUP_ERRORS: ReadonlySet<unknown> = new Set(["ESRCH", "EPERM"]);

export interface JvmLaunch {
  java: string;
  jar: string;
  runDir: string;
  env: Record<string, string>;
  // System properties the JVM reads from its stdin.
  secrets: Readonly<Record<string, string>>;
}

export interface Jvm {
  pid: number;
  log: string;
  exited: Promise<ProcessExit>;
  // How the JVM ended, or null while it runs.
  exit(): ProcessExit | null;
  // SIGTERM to its process group, then SIGKILL once the grace period runs out.
  stop(): Promise<void>;
}

// Detached into a process group of its own, so the terminal's Ctrl-C reaches `mb-env`, which stops
// the JVM itself, and a signal to the group reaches the JVM and its lifeline alike.
export async function startJvm(launch: JvmLaunch): Promise<Jvm> {
  const log = join(launch.runDir, LOG_FILE);
  const logConfig = join(launch.runDir, LOG_CONFIG_FILE);
  const tmp = join(launch.runDir, TMP_DIR);
  await mkdir(tmp);
  await writeFile(logConfig, PORT_LOG_CONFIG);
  const args = [
    ...JVM_OPTIONS,
    `-Dlog4j2.configurationFile=classpath:log4j2.xml,${pathToFileURL(logConfig).href}`,
    STDIN_OPTIONS,
    `-Djava.io.tmpdir=${tmp}`,
    "-jar",
    launch.jar,
  ];
  const output = await open(log, "a");
  const child = spawn(
    BASH,
    ["-c", STDIN_RELAY, String(process.pid), launch.runDir, launch.java, ...args],
    { cwd: launch.runDir, env: launch.env, detached: true, stdio: ["pipe", output.fd, output.fd] },
  );
  await output.close();
  let ended: ProcessExit | null = null;
  const exited = new Promise<ProcessExit>((resolve, reject) => {
    child.once("exit", (code, signal) => {
      ended = { code, signal };
      resolve(ended);
    });
    child.once("error", reject);
  });
  const { pid: spawnedPid, stdin } = child;
  if (spawnedPid === undefined || stdin === null) {
    await exited;
    throw new Error(`${BASH} did not start`);
  }
  const pid = spawnedPid;
  // A JVM that exits before it reads its options closes the pipe; its exit says why.
  stdin.on("error", () => undefined);
  stdin.end(optionsFile(launch.secrets));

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

  return { pid, log, exited, exit: () => ended, stop };
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch (error) {
    // macOS answers EPERM for a group whose processes have all exited but are not reaped yet.
    if (!(error instanceof Error && "code" in error && GONE_GROUP_ERRORS.has(error.code))) {
      throw error;
    }
  }
}

export async function readLog(jvm: Jvm): Promise<string> {
  return readFile(jvm.log, "utf8");
}
