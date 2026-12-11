import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_BOOT_TIMEOUT_MS,
  doctorOptions,
  MS_PER_SECOND,
  parseInvocation,
  releaseToFetch,
  type RunOptions,
  runOptions,
  USAGE,
} from "./args";
import { StageError } from "./stage";

const SHA256 = "C9EA1D2A8E00A95FCF44EEFE8A734B4B4BDACEB83EC2721EDDFB2ED235423684";
const JAR_FLAGS = ["--jar", "metabase.jar", "--sha256", SHA256];
const JAR = { kind: "file", path: "metabase.jar", sha256: SHA256.toLowerCase() } as const;

function usageFailure(work: () => unknown): StageError {
  try {
    work();
  } catch (error) {
    if (error instanceof StageError) {
      return error;
    }
    throw error;
  }
  throw new Error("the arguments were accepted");
}

// What a run's flags describe, with no config file under them.
function runOf(argv: string[]): RunOptions {
  const invocation = parseInvocation(argv);
  if (invocation.kind !== "run") {
    throw new Error(`${argv.join(" ")} is no run`);
  }
  return runOptions(invocation.settings, invocation);
}

describe("parseInvocation", () => {
  it("parses a run's flags, its config file, --json and the command after --", () => {
    expect(
      parseInvocation([
        "run",
        ...JAR_FLAGS,
        "--content",
        "git:origin/main",
        "--config",
        "mb-env.config.yml",
        "--json",
        "--",
        "mb",
        "transform",
        "list",
      ]),
    ).toEqual({
      kind: "run",
      settings: { jar: "metabase.jar", sha256: SHA256, content: "git:origin/main" },
      config: "mb-env.config.yml",
      json: true,
      command: "mb",
      commandArgs: ["transform", "list"],
    });
  });

  it("parses fetch and doctor, which run no command", () => {
    expect([
      parseInvocation(["fetch", "--metabase", "1.65.9"]),
      parseInvocation(["doctor", "--config", "mb-env.config.yml", "--json"]),
    ]).toEqual([
      { kind: "fetch", settings: { metabase: "1.65.9" }, config: null, json: false },
      { kind: "doctor", settings: {}, config: "mb-env.config.yml", json: true },
    ]);
  });

  it("answers help for no arguments and for --help or -h before --", () => {
    expect([
      parseInvocation([]),
      parseInvocation(["--help"]),
      parseInvocation(["run", "-h"]),
      parseInvocation(["fetch", "--help"]),
      parseInvocation(["run", ...JAR_FLAGS, "--help", "--", "true"]),
    ]).toEqual([
      { kind: "help" },
      { kind: "help" },
      { kind: "help" },
      { kind: "help" },
      { kind: "help" },
    ]);
  });

  it.each([
    [["--", "mb", "transform", "list"], 'missing "run" before "--"'],
    [["--"], 'missing "run" before "--"'],
    [["up", ...JAR_FLAGS, "--", "true"], 'unknown command "up"; mb-env has run, fetch, doctor'],
    [["run", ...JAR_FLAGS], "missing -- <command> after the options"],
    [["run", ...JAR_FLAGS, "--"], "missing -- <command> after the options"],
    [["run", ...JAR_FLAGS, "--", ""], "missing -- <command> after the options"],
    [["fetch", "--metabase", "1.65.9", "--", "true"], "fetch runs no command, so it takes no --"],
    [["fetch", ...JAR_FLAGS], "fetch takes no --jar"],
    [["doctor", "--content", "git:HEAD"], "doctor takes no --content"],
    [["run", ...JAR_FLAGS, "--db", "x", "--", "true"], "Unknown option '--db'"],
    [["run", ...JAR_FLAGS, "stray", "--", "true"], "Unexpected argument 'stray'"],
  ])("refuses %j as usage: %s", (argv, message) => {
    const error = usageFailure(() => parseInvocation(argv));
    // `parseArgs` words its own refusals, which differ between Node releases.
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(message);
    expect(error.message.endsWith(`\n\n${USAGE}`)).toBe(true);
  });
});

describe("runOptions", () => {
  it("reads a jar, content and a boot timeout", () => {
    expect(
      runOf([
        "run",
        ...JAR_FLAGS,
        "--content",
        "git:origin/main",
        "--boot-timeout",
        "90s",
        "--",
        "mb",
      ]),
    ).toEqual({
      jar: JAR,
      contentRef: "origin/main",
      bootTimeoutMs: 90_000,
      command: "mb",
      commandArgs: [],
    });
  });

  it("starts empty with the default boot timeout when neither is given", () => {
    expect(runOf(["run", ...JAR_FLAGS, "--", "true"])).toEqual({
      jar: JAR,
      contentRef: null,
      bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
      command: "true",
      commandArgs: [],
    });
  });

  it("leaves a --help after -- to the command", () => {
    expect(runOf(["run", ...JAR_FLAGS, "--boot-timeout", "1h", "--", "mb", "--help"])).toEqual({
      jar: JAR,
      contentRef: null,
      bootTimeoutMs: 3_600_000,
      command: "mb",
      commandArgs: ["--help"],
    });
  });

  it("names a pinned release's jar with --metabase", () => {
    expect(runOf(["run", "--metabase", "1.64.11", "--", "true"]).jar).toEqual({
      kind: "release",
      release: "1.64.11",
    });
  });

  it.each([
    [
      ["run", "--", "true"],
      "--metabase <release>, or --jar <path> with --sha256 <hex>, is required",
    ],
    [["run", "--sha256", SHA256, "--", "true"], "--jar is required"],
    [["run", "--jar", "metabase.jar", "--", "true"], "--sha256 is required"],
    [
      ["run", "--metabase", "1.65.9", ...JAR_FLAGS, "--", "true"],
      "--metabase names a pinned jar, so it takes no --jar or --sha256",
    ],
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
  ])("refuses %j as usage: %s", (argv, message) => {
    const error = usageFailure(() => runOf(argv));
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(message);
  });

  it("refuses a config's databases, which need --db", () => {
    const invocation = parseInvocation(["run", ...JAR_FLAGS, "--", "true"]);
    if (invocation.kind !== "run") {
      throw new Error("no run");
    }
    const error = usageFailure(() =>
      runOptions({ ...invocation.settings, db: ["warehouse=env:WAREHOUSE_URL"] }, invocation),
    );
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(
      "the config's db needs --db, which this mb-env does not have yet",
    );
  });
});

describe("releaseToFetch", () => {
  it("answers the pinned release --metabase names", () => {
    expect(releaseToFetch({ metabase: "1.66.0.7-beta" })).toBe("1.66.0.7-beta");
  });

  it.each([
    [{}, "fetch needs --metabase <release>, or a --config that sets metabase"],
    [
      { metabase: "1.65" },
      "--metabase takes a full release, not 1.65, which names no one jar: one of 1.64.11, 1.65.9, 1.66.0.7-beta",
    ],
    [
      { metabase: "1.65.8" },
      "mb-env pins no jar for --metabase 1.65.8: it pins 1.64.11, 1.65.9, 1.66.0.7-beta",
    ],
  ])("refuses %j as usage: %s", (settings, message) => {
    const error = usageFailure(() => releaseToFetch(settings));
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(message);
  });
});

describe("doctorOptions", () => {
  it("checks no jar when none is named, and op only for an op:// reference", () => {
    expect([
      doctorOptions({}),
      doctorOptions({ db: ["warehouse=env:WAREHOUSE_URL"] }),
      doctorOptions({ metabase: "1.65.9", db: ["warehouse=op://Engineering/warehouse/url"] }),
    ]).toEqual([
      { jar: null, usesOp: false },
      { jar: null, usesOp: false },
      { jar: { kind: "release", release: "1.65.9" }, usesOp: true },
    ]);
  });
});

describe("runOptions, for any input", () => {
  it("hands every argument after the first -- to the command, as it was given", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), fc.array(fc.string()), (command, commandArgs) => {
        expect(runOf(["run", ...JAR_FLAGS, "--", command, ...commandArgs])).toEqual({
          jar: JAR,
          contentRef: null,
          bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
          command,
          commandArgs,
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
          const flags = ["run", ...JAR_FLAGS, "--boot-timeout", `${String(amount)}${unit}`];
          expect(runOf([...flags, "--", "true"]).bootTimeoutMs).toBe(amount * ms);
        }),
      );
      fc.assert(
        fc.property(fc.integer({ min: most + 1, max: 1_000_000_000 }), (amount) => {
          const time = `${String(amount)}${unit}`;
          expect(
            usageFailure(() => runOf(["run", ...JAR_FLAGS, "--boot-timeout", time, "--", "true"]))
              .message,
          ).toContain(`--boot-timeout is at most 24h, not "${time}"`);
        }),
      );
    }
  });
});
