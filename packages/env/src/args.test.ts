import { describe, expect, it } from "vitest";

import { DEFAULT_BOOT_TIMEOUT_MS, parseRequest, USAGE } from "./args";
import { EXIT, StageError } from "./exit";

const SHA256 = "E57E411DF42519AF8E6E7E68EDE64932E62DFFAAC40B02830D5FFCAF6B79E5F3";
const JAR_FLAGS = ["--jar", "metabase.jar", "--sha256", SHA256];

function usageFailure(argv: string[]): StageError {
  try {
    parseRequest(argv);
  } catch (error) {
    if (error instanceof StageError) {
      return error;
    }
    throw error;
  }
  throw new Error(`parseRequest accepted ${argv.join(" ")}`);
}

describe("parseRequest", () => {
  it("parses a run with content, a boot timeout and the command after --", () => {
    expect(
      parseRequest([
        "run",
        ...JAR_FLAGS,
        "--content",
        "git:origin/main",
        "--boot-timeout",
        "90s",
        "--",
        "mb",
        "transform",
        "list",
        "--json",
      ]),
    ).toEqual({
      kind: "run",
      args: {
        jar: "metabase.jar",
        sha256: SHA256.toLowerCase(),
        gitRef: "origin/main",
        bootTimeoutMs: 90_000,
        command: "mb",
        commandArgs: ["transform", "list", "--json"],
      },
    });
  });

  it("starts empty with the default boot timeout when neither is given", () => {
    expect(parseRequest(["run", ...JAR_FLAGS, "--", "true"])).toEqual({
      kind: "run",
      args: {
        jar: "metabase.jar",
        sha256: SHA256.toLowerCase(),
        gitRef: null,
        bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
        command: "true",
        commandArgs: [],
      },
    });
  });

  it("leaves a --help after -- to the command", () => {
    expect(parseRequest(["run", ...JAR_FLAGS, "--", "mb", "--help"])).toEqual({
      kind: "run",
      args: expect.objectContaining({ command: "mb", commandArgs: ["--help"] }),
    });
  });

  it("answers help for no arguments and for --help before --", () => {
    expect([parseRequest([]), parseRequest(["run", "--help"])]).toEqual([
      { kind: "help" },
      { kind: "help" },
    ]);
  });

  it.each([
    [["up", ...JAR_FLAGS, "--", "true"], 'unknown command "up"'],
    [["run", ...JAR_FLAGS], 'run needs a command after "--"'],
    [["run", ...JAR_FLAGS, "--"], 'run needs a command after "--"'],
    [["run", "--sha256", SHA256, "--", "true"], "--jar is required"],
    [["run", "--jar", "metabase.jar", "--", "true"], "--sha256 is required"],
    [
      ["run", "--jar", "m.jar", "--sha256", "abc", "--", "true"],
      '--sha256 takes 64 hex digits, got "abc"',
    ],
    [
      ["run", ...JAR_FLAGS, "--content", "file:.", "--", "true"],
      '--content takes git:<ref>, got "file:."',
    ],
    [
      ["run", ...JAR_FLAGS, "--content", "git:", "--", "true"],
      '--content takes git:<ref>, got "git:"',
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "300", "--", "true"],
      '--boot-timeout takes a time such as 90s or 5m, got "300"',
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "0s", "--", "true"],
      "--boot-timeout must be longer than 0",
    ],
    [["run", ...JAR_FLAGS, "--db", "x", "--", "true"], "Unknown option '--db'"],
    [["run", ...JAR_FLAGS, "stray", "--", "true"], "Unexpected argument 'stray'"],
  ])("refuses %j as usage: %s", (argv, message) => {
    const error = usageFailure(argv);
    expect(error.exitCode).toBe(EXIT.usage);
    expect(error.message).toContain(message);
    expect(error.message).toContain(USAGE);
  });
});
