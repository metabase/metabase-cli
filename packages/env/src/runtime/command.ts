import { spawn } from "node:child_process";

// How a child process ended: exactly one of the two is set.
export interface ProcessExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface RunningCommand {
  // Rejects when the command could not be started at all.
  exited: Promise<ProcessExit>;
  stop(): void;
}

// `<command>` shares `mb-env`'s terminal and process group, so a Ctrl-C reaches it directly.
export function startCommand(
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): RunningCommand {
  const child = spawn(command, args, { env, stdio: "inherit" });
  const exited = new Promise<ProcessExit>((resolve, reject) => {
    child.once("exit", (code, signal) => resolve({ code, signal }));
    child.once("error", reject);
  });
  return { exited, stop: () => child.kill("SIGTERM") };
}

export function describeExit(exit: ProcessExit): string {
  return exit.signal === null ? `exited ${String(exit.code)}` : `was killed by ${exit.signal}`;
}
