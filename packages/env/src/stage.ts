import { errorMessage } from "@metabase/client";

// 0, 1, 2 and 130 keep `mb`'s meanings; 3 to 7 name the stage of the environment that failed, and
// 10 the command, so a CI job tells from the code alone which one to blame.
export const EXIT_CODES = {
  ok: 0,
  failure: 1,
  usage: 2,
  check: 3,
  fetch: 4,
  metabase: 5,
  setup: 6,
  import: 7,
  command: 10,
  interrupt: 130,
} as const;

export const STAGES = ["usage", "check", "fetch", "metabase", "setup", "import"] as const;
export type Stage = (typeof STAGES)[number];

export class StageError extends Error {
  readonly stage: Stage;

  constructor(stage: Stage, message: string, options?: ErrorOptions) {
    super(message, options);
    this.stage = stage;
  }
}

export function exitCodeFor(error: unknown): number {
  return error instanceof StageError ? EXIT_CODES[error.stage] : EXIT_CODES.failure;
}

// An unexpected failure inside a stage is that stage's; an interrupt stays an interrupt.
export async function inStage<T>(
  stage: Stage,
  what: string,
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StageError || signal.aborted) {
      throw error;
    }
    throw new StageError(stage, `${what}: ${errorMessage(error)}`, { cause: error });
  }
}

// How a child process ended: exactly one of the two is set.
export interface ChildExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

// The command's own code is not passed through: a check that exits 5 would read as a failed boot.
export function commandExitCode(exit: ChildExit): number {
  return exit.code === 0 ? EXIT_CODES.ok : EXIT_CODES.command;
}

export function describeExit(exit: ChildExit): string {
  return exit.signal === null ? `exited ${String(exit.code)}` : `was killed by ${exit.signal}`;
}
