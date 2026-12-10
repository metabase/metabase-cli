// The exit code names the stage that failed, so a CI job can tell a broken environment from a
// failed check. 0, 1, 2 and 130 mean what they mean for `mb`; 4 is kept for a failed download.
export const EXIT = {
  ok: 0,
  failure: 1,
  usage: 2,
  check: 3,
  metabase: 5,
  setup: 6,
  import: 7,
  command: 10,
  interrupt: 130,
} as const;
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

export class StageError extends Error {
  readonly exitCode: ExitCode;

  constructor(exitCode: ExitCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.exitCode = exitCode;
  }
}
