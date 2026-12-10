import { describe, expect, it } from "vitest";

import { parseInvocation } from "./args";
import { StageError } from "./stage";

const SHA = "C9EA1D2A8E00A95FCF44EEFE8A734B4B4BDACEB83EC2721EDDFB2ED235423684";

function usageError(argv: string[]): StageError {
  try {
    parseInvocation(argv);
  } catch (error) {
    if (error instanceof StageError) {
      return error;
    }
    throw error;
  }
  throw new Error(`parsed ${argv.join(" ")} without an error`);
}

describe("parseInvocation", () => {
  it("reads every option and keeps the command's own flags", () => {
    const argv = [
      "run",
      "--jar",
      "mb.jar",
      "--sha256",
      SHA,
      "--content",
      "git:origin/main",
      "--boot-timeout",
      "90s",
      "--",
      "mb",
      "ci",
      "run",
      "--base",
      "origin/main",
    ];

    expect(parseInvocation(argv)).toEqual({
      kind: "run",
      options: {
        jar: "mb.jar",
        sha256: SHA.toLowerCase(),
        contentRef: "origin/main",
        bootTimeoutMs: 90_000,
        command: "mb",
        commandArgs: ["ci", "run", "--base", "origin/main"],
      },
    });
  });

  it("starts Metabase empty with a five-minute boot timeout by default", () => {
    expect(parseInvocation(["run", "--jar", "mb.jar", "--sha256", SHA, "--", "true"])).toEqual({
      kind: "run",
      options: {
        jar: "mb.jar",
        sha256: SHA.toLowerCase(),
        contentRef: null,
        bootTimeoutMs: 300_000,
        command: "true",
        commandArgs: [],
      },
    });
  });

  it("answers help with no arguments or --help", () => {
    expect([[], ["--help"], ["run", "--help"]].map(parseInvocation)).toEqual([
      { kind: "help" },
      { kind: "help" },
      { kind: "help" },
    ]);
  });

  it("refuses a bad invocation as a usage error", () => {
    const cases: [string[], string][] = [
      [["up"], 'unknown command "up"'],
      [["run", "--sha256", SHA, "--", "true"], "--jar is required"],
      [["run", "--jar", "mb.jar", "--sha256", "abc", "--", "true"], "--sha256 takes 64 hex digits"],
      [
        ["run", "--jar", "mb.jar", "--sha256", SHA, "--content", "file:.", "--", "true"],
        "--content takes git:<ref>",
      ],
      [
        ["run", "--jar", "mb.jar", "--sha256", SHA, "--boot-timeout", "5", "--", "true"],
        "--boot-timeout takes a time",
      ],
      [
        ["run", "--jar", "mb.jar", "--sha256", SHA, "--db", "x", "--", "true"],
        "Unknown option '--db'",
      ],
      [["run", "--jar", "mb.jar", "--sha256", SHA], "missing -- <command>"],
    ];

    for (const [argv, message] of cases) {
      const error = usageError(argv);
      expect(error.stage).toBe("usage");
      expect(error.message).toContain(message);
    }
  });
});
