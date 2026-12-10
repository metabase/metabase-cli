import { spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";

import type { ChildExit } from "../stage";

import { isErrno } from "./process";

const BASH = "/bin/bash";
// Bash reads ~/.bashrc when its stdin is a socket, as Node's pipe is, taking it for a remote shell;
// that file could add to the environment the JVM is meant to get from scratch.
const BASH_NO_RC = "--norc";
// macOS has no parent-death signal, so a lifeline in the JVM's process group polls mb-env's pid
// ($1). Once mb-env is gone, even after `kill -9`, it kills the JVM ($2) and deletes the run
// folder ($3), as mb-env's own stop would have. It ends by itself once the JVM is gone.
const LIFELINE =
  'while kill -0 "$1"; do kill -0 "$2" || exit 0; /bin/sleep 1; done; kill -KILL "$2"; /bin/rm -rf -- "$3"';
// The java launcher reads more options from its stdin (`@/dev/stdin`), so the secrets in them reach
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
  "@/dev/stdin",
];
// Metabase's settings library reads `.lein-env` from the working directory, which could set any
// setting the environment leaves unset; no program of the person's can write in `/`.
const JVM_WORKING_DIR = "/";
const LOG_FILE_MODE = 0o600;

export interface JvmLaunch {
  java: string;
  jar: string;
  runDir: string;
  logFile: string;
  // Built from scratch: the JVM inherits nothing from mb-env's environment.
  env: Record<string, string>;
  // System properties, sent on stdin.
  properties: Record<string, string>;
}

export interface Jvm {
  pid: number;
  exited: Promise<ChildExit>;
  kill(): void;
}

export function spawnJvm(launch: JvmLaunch): Jvm {
  const log = openSync(launch.logFile, "a", LOG_FILE_MODE);
  const args = [
    String(process.pid),
    launch.runDir,
    launch.java,
    ...JVM_OPTIONS,
    "-jar",
    launch.jar,
  ];
  const child = spawn(BASH, [BASH_NO_RC, "-c", RELAY, "mb-env-jvm", ...args], {
    cwd: JVM_WORKING_DIR,
    env: launch.env,
    detached: true,
    stdio: ["pipe", log, log],
  });
  closeSync(log);
  const exited = new Promise<ChildExit>((resolve) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
    child.once("error", () => resolve({ code: null, signal: null }));
  });
  const { pid, stdin } = child;
  if (pid === undefined || stdin === null) {
    throw new Error(`could not start ${BASH}`);
  }
  // A JVM that exits before it reads its options closes the pipe; its exit says why.
  stdin.once("error", () => undefined);
  stdin.end(
    Object.entries(launch.properties)
      .map(([name, value]) => optionLine(name, value))
      .join(""),
  );
  return { pid, exited, kill: () => killGroup(pid) };
}

// Quoted with the escapes the java launcher reads in an option file.
function optionLine(name: string, value: string): string {
  const escaped = value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r");
  return `"-D${name}=${escaped}"\n`;
}

// The JVM leads its own process group, which holds the lifeline too.
function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    // EPERM: macOS answers so for a group whose processes exited but are not reaped yet.
    if (!isErrno(error, "ESRCH") && !isErrno(error, "EPERM")) {
      throw error;
    }
  }
}
