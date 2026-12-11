import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { DEFAULT_BOOT_TIMEOUT_MS, parseInvocation, USAGE } from "./args";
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
        content: { kind: "git", ref: "origin/main" },
        databases: [],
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
        content: null,
        databases: [],
        bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
        command: "true",
        commandArgs: [],
      },
    });
  });

  it("parses file: content and each --db with its secret reference", () => {
    expect(
      parseInvocation([
        "run",
        ...JAR_FLAGS,
        "--content",
        "file:.",
        "--db",
        "Warehouse=env:WAREHOUSE_URL",
        "--db",
        "Sales=op://Engineering/sales-db/url",
        "--db",
        "Events=keychain:metabase-warehouses/events",
        "--",
        "true",
      ]),
    ).toEqual({
      kind: "run",
      options: {
        jar: "metabase.jar",
        sha256: SHA256.toLowerCase(),
        content: { kind: "file", path: "." },
        databases: [
          { name: "Warehouse", ref: { kind: "env", variable: "WAREHOUSE_URL" } },
          { name: "Sales", ref: { kind: "op", reference: "op://Engineering/sales-db/url" } },
          {
            name: "Events",
            ref: { kind: "keychain", service: "metabase-warehouses", account: "events" },
          },
        ],
        bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
        command: "true",
        commandArgs: [],
      },
    });
  });

  it("refuses a literal connection URL without quoting it", () => {
    const error = usageFailure([
      "run",
      ...JAR_FLAGS,
      "--db",
      "wh=postgres://u:canary-password@h/db",
      "--",
      "true",
    ]);

    expect(error.stage).toBe("usage");
    expect(error.message).toContain(
      "--db wh: not a secret reference (env:<VAR>, op://<vault>/<item>/<field> or keychain:<service>/<account>); --db never takes the secret itself",
    );
    expect(error.message).not.toContain("canary-password");
  });

  it("leaves a --help after -- to the command", () => {
    expect(
      parseInvocation(["run", ...JAR_FLAGS, "--boot-timeout", "1h", "--", "mb", "--help"]),
    ).toEqual({
      kind: "run",
      options: {
        jar: "metabase.jar",
        sha256: SHA256.toLowerCase(),
        content: null,
        databases: [],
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
    [["down", ...JAR_FLAGS, "--", "true"], 'unknown command "down"; mb-env has two: run and up'],
    [
      ["up", ...JAR_FLAGS, "--save-profile", "wt-a", "--", "true"],
      "up runs no command: it serves until a signal stops it; run takes -- <command>",
    ],
    [["up", ...JAR_FLAGS], "--save-profile is required"],
    [["up", ...JAR_FLAGS, "--save-profile="], "--save-profile is required"],
    [["up", "--save-profile", "wt-a", "--sha256", SHA256], "--jar is required"],
    [
      ["up", ...JAR_FLAGS, "--save-profile", "wt a"],
      '--save-profile takes up to 64 letters, digits, ".", "_" and "-", starting with a letter or digit, not "wt a"',
    ],
    [
      ["up", ...JAR_FLAGS, "--save-profile=--yes"],
      '--save-profile takes up to 64 letters, digits, ".", "_" and "-", starting with a letter or digit, not "--yes"',
    ],
    [
      ["run", ...JAR_FLAGS, "--save-profile", "wt-a", "--", "true"],
      "--save-profile is for up only; run hands its Metabase to <command>",
    ],
    [["run", ...JAR_FLAGS], "missing -- <command> after the options"],
    [["run", ...JAR_FLAGS, "--"], "missing -- <command> after the options"],
    [["run", "--sha256", SHA256, "--", "true"], "--jar is required"],
    [["run", "--jar", "metabase.jar", "--", "true"], "--sha256 is required"],
    [
      ["run", "--jar", "m.jar", "--sha256", "abc", "--", "true"],
      '--sha256 takes 64 hex digits, not "abc"',
    ],
    [
      ["run", ...JAR_FLAGS, "--content", "git:", "--", "true"],
      '--content takes git:<ref> or file:<path>, not "git:"',
    ],
    [
      ["run", ...JAR_FLAGS, "--content", "file:", "--", "true"],
      '--content takes git:<ref> or file:<path>, not "file:"',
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
    [
      ["run", ...JAR_FLAGS, "--db", "env:WAREHOUSE_URL", "--", "true"],
      "--db takes <name>=<reference>, a secret reference",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "=env:WAREHOUSE_URL", "--", "true"],
      "--db takes <name>=<reference>, a secret reference",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:", "--", "true"],
      '--db wh: "env:" names no environment variable',
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:MB_API_KEY", "--", "true"],
      '--db wh: "env:MB_API_KEY" names one of mb\'s own variables',
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=op://Engineering/item", "--", "true"],
      '--db wh: "op://Engineering/item" is not op://<vault>/<item>/<field>',
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=keychain:service", "--", "true"],
      '--db wh: "keychain:service" is not keychain:<service>/<account>',
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:A", "--db", "wh=env:B", "--", "true"],
      "--db names wh twice",
    ],
    [["run", ...JAR_FLAGS, "stray", "--", "true"], "Unexpected argument 'stray'"],
  ])("refuses %j as usage: %s", (argv, message) => {
    const error = usageFailure(argv);
    // `parseArgs` words its own refusals, which differ between Node releases.
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(message);
    expect(error.message.endsWith(`\n\n${USAGE}`)).toBe(true);
  });
});

describe("parseInvocation for up", () => {
  it("parses up with the options run takes and the profile to save", () => {
    expect(
      parseInvocation([
        "up",
        ...JAR_FLAGS,
        "--content",
        "file:.",
        "--db",
        "Warehouse=env:WAREHOUSE_URL",
        "--boot-timeout",
        "2m",
        "--save-profile",
        "wt-a",
      ]),
    ).toEqual({
      kind: "up",
      options: {
        jar: "metabase.jar",
        sha256: SHA256.toLowerCase(),
        content: { kind: "file", path: "." },
        databases: [{ name: "Warehouse", ref: { kind: "env", variable: "WAREHOUSE_URL" } }],
        bootTimeoutMs: 120_000,
        profile: "wt-a",
      },
    });
  });

  it("answers help for up --help", () => {
    expect(parseInvocation(["up", "--help"])).toEqual({ kind: "help" });
  });
});

const NAME_START = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"];
const NAME_REST = [...NAME_START, ".", "_", "-"];
const MAX_PROFILE_NAME = 64;

// A name `up` takes: a letter or digit, then up to 63 of those or ".", "_" and "-".
const profileName = fc
  .tuple(
    fc.constantFrom(...NAME_START),
    fc.array(fc.constantFrom(...NAME_REST), { maxLength: MAX_PROFILE_NAME - 1 }),
  )
  .map(([first, rest]) => [first, ...rest].join(""));

function savedProfile(argv: string[]): string | null {
  try {
    const invocation = parseInvocation(argv);
    return invocation.kind === "up" ? invocation.options.profile : null;
  } catch (error) {
    if (error instanceof StageError && error.stage === "usage") {
      return null;
    }
    throw error;
  }
}

describe("--save-profile", () => {
  it("takes every well-formed name as it is, given as one argument or two", () => {
    fc.assert(
      fc.property(profileName, (name) => {
        expect([
          savedProfile(["up", ...JAR_FLAGS, "--save-profile", name]),
          savedProfile(["up", ...JAR_FLAGS, `--save-profile=${name}`]),
        ]).toEqual([name, name]);
      }),
    );
  });

  it("refuses as usage any name longer than 64 characters", () => {
    fc.assert(
      fc.property(profileName, fc.constantFrom(...NAME_REST), (name, extra) => {
        const long = name.padEnd(MAX_PROFILE_NAME + 1, extra);
        expect(savedProfile(["up", ...JAR_FLAGS, `--save-profile=${long}`])).toBeNull();
      }),
    );
  });

  it("answers, for any string at all, either usage or a name mb can never read as a flag", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), (text) => {
        const saved = savedProfile(["up", ...JAR_FLAGS, `--save-profile=${text}`]);
        expect(
          saved === null || (saved === text && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(saved)),
        ).toBe(true);
      }),
    );
  });

  it("refuses as usage a name holding any other character", () => {
    fc.assert(
      fc.property(
        profileName,
        fc
          .string({ unit: "binary", minLength: 1, maxLength: 1 })
          .filter((character) => !NAME_REST.includes(character)),
        fc.nat(),
        (name, character, at) => {
          const index = at % (name.length + 1);
          const tainted = `${name.slice(0, index)}${character}${name.slice(index)}`;
          expect(savedProfile(["up", ...JAR_FLAGS, `--save-profile=${tainted}`])).toBeNull();
        },
      ),
    );
  });
});
