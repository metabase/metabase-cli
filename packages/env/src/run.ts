import { randomBytes } from "node:crypto";
import { resolve } from "node:path";

import { errorMessage } from "@metabase/client";

import type { RunOptions } from "./args";
import { commandEnd } from "./events";
import { childEnv, type Environment, runProfile } from "./handoff";
import {
  checkInstance,
  exitWithin,
  type Instance,
  type InstanceContext,
  JVM_EXIT_GRACE_MS,
  withInstance,
} from "./instance";
import { findOnPath, isExecutable, startCommand } from "./runtime/process";
import { type ChildExit, commandExitCode, describeExit, EXIT_CODES, StageError } from "./stage";

const RUN_ID_BYTES = 4;
// How long an interrupted or orphaned `<command>` may take to end on SIGTERM before SIGKILL.
const COMMAND_STOP_GRACE_MS = 10_000;

interface RunContext extends InstanceContext {
  options: RunOptions;
}

export async function run(context: RunContext): Promise<number> {
  const { options, cwd, env } = context;
  await findCommand(options.command, cwd, env["PATH"]);
  const checked = await checkInstance(context);
  const runId = randomBytes(RUN_ID_BYTES).toString("hex");
  const code = await withInstance(context, checked, async (instance) => {
    const handoff = childEnv(env, {
      url: instance.url,
      apiKey: instance.apiKey,
      runId,
      secretVariables: checked.secretVariables,
    });
    // A login inside `<command>` wrote this profile, if any.
    instance.logOutAtStop(runProfile(runId));
    instance.emit({ type: "env.command.start", argv: [options.command, ...options.commandArgs] });
    return runCommand(context, instance, handoff);
  });
  // A Ctrl-C reaches `<command>` too, which may exit before mb-env's own handler runs; the stop
  // that follows lets the handler run, so the interrupt still decides the code.
  return context.signal.aborted ? EXIT_CODES.interrupt : code;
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

// The command's exit. The JVM dying stops it and fails the run; an interrupt stops it and wins
// over however it then ended, since a Ctrl-C reaches it and `mb-env` alike.
async function runCommand(
  { options, signal }: RunContext,
  { jvm, emit }: Instance,
  env: Environment,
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
    emit({
      type: "env.error",
      stage: null,
      message: `could not start ${options.command}: ${errorMessage(error)}`,
    });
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
  emit(commandEnd(options.command, exit));
  return commandExitCode(exit);
}
