// 0, 1, 2 and 130 keep `mb`'s meanings; 3 to 7 name the stage of the environment that failed, and
// 10 the command, so a CI job tells from the code alone which one to blame.
export const EXIT_CODES = {
  ok: 0,
  failure: 1,
  usage: 2,
  check: 3,
  metabase: 5,
  databases: 6,
  import: 7,
  command: 10,
  interrupt: 130,
} as const;

export type Stage = "usage" | "check" | "metabase" | "databases" | "import";

export class StageError extends Error {
  constructor(
    readonly stage: Stage,
    message: string,
  ) {
    super(message);
  }
}

export function exitCodeFor(error: unknown): number {
  return error instanceof StageError ? EXIT_CODES[error.stage] : EXIT_CODES.failure;
}

export interface ChildExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

// The command's own code is not passed through: a check that exits 5 would read as a failed boot.
export function commandExitCode(exit: ChildExit): number {
  return exit.code === 0 ? EXIT_CODES.ok : EXIT_CODES.command;
}
