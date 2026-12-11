import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { DEFAULT_BOOT_TIMEOUT_MS, MS_PER_SECOND, parseInvocation, USAGE } from "./args";
import { StageError } from "./stage";

const SHA256 = "C9EA1D2A8E00A95FCF44EEFE8A734B4B4BDACEB83EC2721EDDFB2ED235423684";
const JAR_FLAGS = ["--jar", "metabase.jar", "--sha256", SHA256];

function usageFailure(argv: string[]): StageError {
  try {
    parseInvocation(argv);
  } catch (error) {
    if (error instanceof StageError) {
      return error;
    }
    throw error;
  }
  throw new Error(`parseInvocation accepted ${argv.join(" ")}`);
}

describe("parseInvocation", () => {
  it("parses a run with content, a boot timeout and the command after --", () => {
    expect(
      parseInvocation([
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
      options: {
        jar: "metabase.jar",
        sha256: SHA256.toLowerCase(),
        contentRef: "origin/main",
        bootTimeoutMs: 90_000,
        command: "mb",
        commandArgs: ["transform", "list", "--json"],
      },
    });
  });

  it("starts empty with the default boot timeout when neither is given", () => {
    expect(parseInvocation(["run", ...JAR_FLAGS, "--", "true"])).toEqual({
      kind: "run",
      options: {
        jar: "metabase.jar",
        sha256: SHA256.toLowerCase(),
        contentRef: null,
        bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
        command: "true",
        commandArgs: [],
      },
    });
  });

  it("leaves a --help after -- to the command", () => {
    expect(
      parseInvocation(["run", ...JAR_FLAGS, "--boot-timeout", "1h", "--", "mb", "--help"]),
    ).toEqual({
      kind: "run",
      options: {
        jar: "metabase.jar",
        sha256: SHA256.toLowerCase(),
        contentRef: null,
        bootTimeoutMs: 3_600_000,
        command: "mb",
        commandArgs: ["--help"],
      },
    });
  });

  it("answers help for no arguments and for --help or -h before --", () => {
    expect([
      parseInvocation([]),
      parseInvocation(["--help"]),
      parseInvocation(["run", "-h"]),
      parseInvocation(["run", ...JAR_FLAGS, "--help", "--", "true"]),
    ]).toEqual([{ kind: "help" }, { kind: "help" }, { kind: "help" }, { kind: "help" }]);
  });

  it.each([
    [["--", "mb", "transform", "list"], 'missing "run" before "--"'],
    [["--"], 'missing "run" before "--"'],
    [["up", ...JAR_FLAGS, "--", "true"], 'unknown command "up"; mb-env has one: run'],
    [["run", ...JAR_FLAGS], "missing -- <command> after the options"],
    [["run", ...JAR_FLAGS, "--"], "missing -- <command> after the options"],
    [["run", ...JAR_FLAGS, "--", ""], "missing -- <command> after the options"],
    [["run", "--sha256", SHA256, "--", "true"], "--jar is required"],
    [["run", "--jar", "metabase.jar", "--", "true"], "--sha256 is required"],
    [
      ["run", "--jar", "m.jar", "--sha256", "abc", "--", "true"],
      '--sha256 takes 64 hex digits, not "abc"',
    ],
    [
      ["run", ...JAR_FLAGS, "--content", "file:.", "--", "true"],
      '--content takes git:<ref>, not "file:."',
    ],
    [
      ["run", ...JAR_FLAGS, "--content", "git:", "--", "true"],
      '--content takes git:<ref>, not "git:"',
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "300", "--", "true"],
      '--boot-timeout takes a time such as 90s, 5m or 1h, not "300"',
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "0s", "--", "true"],
      '--boot-timeout takes a time such as 90s, 5m or 1h, not "0s"',
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "25h", "--", "true"],
      '--boot-timeout is at most 24h, not "25h"',
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "36000m", "--", "true"],
      '--boot-timeout is at most 24h, not "36000m"',
    ],
    [["run", ...JAR_FLAGS, "--db", "x", "--", "true"], "Unknown option '--db'"],
    [["run", ...JAR_FLAGS, "stray", "--", "true"], "Unexpected argument 'stray'"],
  ])("refuses %j as usage: %s", (argv, message) => {
    const error = usageFailure(argv);
    // `parseArgs` words its own refusals, which differ between Node releases.
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(message);
    expect(error.message.endsWith(`\n\n${USAGE}`)).toBe(true);
  });
});

describe("parseInvocation, for any input", () => {
  it("hands every argument after the first -- to the command, as it was given", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), fc.array(fc.string()), (command, commandArgs) => {
        const invocation = parseInvocation(["run", ...JAR_FLAGS, "--", command, ...commandArgs]);
        expect(invocation).toEqual({
          kind: "run",
          options: {
            jar: "metabase.jar",
            sha256: SHA256.toLowerCase(),
            contentRef: null,
            bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
            command,
            commandArgs,
          },
        });
      }),
    );
  });

  it("reads a --boot-timeout of up to 24h in seconds, minutes or hours", () => {
    const units = [
      { unit: "s", ms: MS_PER_SECOND, most: 86_400 },
      { unit: "m", ms: 60 * MS_PER_SECOND, most: 1_440 },
      { unit: "h", ms: 3_600 * MS_PER_SECOND, most: 24 },
    ];
    for (const { unit, ms, most } of units) {
      fc.assert(
        fc.property(fc.integer({ min: 1, max: most }), (amount) => {
          const invocation = parseInvocation([
            "run",
            ...JAR_FLAGS,
            "--boot-timeout",
            `${String(amount)}${unit}`,
            "--",
            "true",
          ]);
          expect(invocation.kind === "run" ? invocation.options.bootTimeoutMs : null).toBe(
            amount * ms,
          );
        }),
      );
      fc.assert(
        fc.property(fc.integer({ min: most + 1, max: 1_000_000_000 }), (amount) => {
          const time = `${String(amount)}${unit}`;
          expect(
            usageFailure(["run", ...JAR_FLAGS, "--boot-timeout", time, "--", "true"]).message,
          ).toContain(`--boot-timeout is at most 24h, not "${time}"`);
        }),
      );
    }
  });
});
