import { describe, expect, it } from "vitest";

import { commandExitCode, exitCodeFor, type Stage, StageError } from "./stage";

describe("exitCodeFor", () => {
  it("names each failing stage by its own code", () => {
    const stages: Stage[] = ["usage", "check", "metabase", "databases", "import"];

    expect(stages.map((stage) => exitCodeFor(new StageError(stage, "failed")))).toEqual([
      2, 3, 5, 6, 7,
    ]);
  });

  it("exits 1 for an error no stage claims", () => {
    expect(exitCodeFor(new Error("unexpected"))).toBe(1);
  });
});

describe("commandExitCode", () => {
  it("exits 0 when the command exited 0", () => {
    expect(commandExitCode({ code: 0, signal: null })).toBe(0);
  });

  it("exits 10 for any other exit, so a command's own 5 never reads as a failed boot", () => {
    const exits = [
      { code: 1, signal: null },
      { code: 5, signal: null },
      { code: null, signal: "SIGKILL" as const },
    ];

    expect(exits.map(commandExitCode)).toEqual([10, 10, 10]);
  });
});
