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
      "--db 1 of 1: not a secret reference (env:<VAR>, op://<vault>/<item>/<field> or keychain:<service>/<account>); --db never takes the secret itself",
    );
    expect(error.message).not.toContain("canary-password");
  });

  it("keeps a name with spaces inside it as typed", () => {
    const invocation = parseInvocation([
      "run",
      ...JAR_FLAGS,
      "--db",
      "Data Warehouse=env:WAREHOUSE_URL",
      "--",
      "true",
    ]);

    expect(invocation.kind === "run" ? invocation.options.databases : null).toEqual([
      { name: "Data Warehouse", ref: { kind: "env", variable: "WAREHOUSE_URL" } },
    ]);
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
    [
      ["up", ...JAR_FLAGS, "--", "true"],
      "the first argument is not a command; mb-env has one: run",
    ],
    [
      ["postgres://u:canary@h/db", "--", "true"],
      "the first argument is not a command; mb-env has one: run",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh", "postgres://u:canary@h/db", "--", "true"],
      "argument 8 is not an option; mb-env run takes only options before --",
    ],
    [
      ["run", ...JAR_FLAGS, "--postgres://u:canary@h/db", "--", "true"],
      "argument 6 is not an option mb-env run takes",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "--canary=x", "--", "true"],
      "--db needs a value; one starting with - goes as --db=<value>",
    ],
    [["run", "--jar"], "--jar needs a value; one starting with - goes as --jar=<value>"],
    [["run", "--help=canary", "--", "true"], "--help takes no value"],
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
      "--db 1 of 1 is not <name>=<reference>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "=env:WAREHOUSE_URL", "--", "true"],
      "--db 1 of 1 is not <name>=<reference>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", " wh=env:WAREHOUSE_URL", "--", "true"],
      "--db 1 of 1 is not <name>=<reference>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:A", "--db", "postgres://u@h/db?a=env:B", "--", "true"],
      "--db 2 of 2 is not <name>=<reference>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:", "--", "true"],
      "--db 1 of 1: env: takes the name of an environment variable, as env:WAREHOUSE_URL",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:MB_API_KEY", "--", "true"],
      "--db 1 of 1: env: may not name one of mb's own MB_ variables",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=op://Engineering/item", "--", "true"],
      "--db 1 of 1: op:// takes op://<vault>/<item>/<field>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=keychain:service", "--", "true"],
      "--db 1 of 1: keychain: takes keychain:<service>/<account>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:A", "--db", "wh=env:B", "--", "true"],
      "--db 1 and 2 name the same database",
    ],
    [
      ["run", ...JAR_FLAGS, "stray", "--", "true"],
      "argument 6 is not an option; mb-env run takes only options before --",
    ],
  ])("refuses %j as usage: %s", (argv, message) => {
    const error = usageFailure(argv);
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(message);
    expect(error.message).not.toContain("canary");
    expect(error.message.endsWith(`\n\n${USAGE}`)).toBe(true);
  });
});

// Characters a generated password draws on: URL punctuation and base64 padding included, so a
// password can hold the `=` the name is split at and the `:`, `/` and `@` a URL is built from.
const PASSWORD_CHARACTERS = [
  ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  ..."!$&*+-._=:/@%?#",
];
// Marks both ends of every generated password. No refusal's own wording holds it, so a refusal
// that does quotes the password, or a part of it reaching either end. Comparing a prefix instead
// fails on a password that starts as the wording does ("argument...").
const MARK = "~";
const PASSWORD = fc
  .string({ unit: fc.constantFrom(...PASSWORD_CHARACTERS), minLength: 6, maxLength: 22 })
  .map((core) => `${MARK}${core}${MARK}`);

// The arguments after `--db`, up to `--`, of a password typed where a reference belongs.
type Mistype = (password: string) => string[];

// Shapes that hold a whole connection URL, which is always refused: with or without a name, a
// query or base64 padding giving it an `=`, a known prefix in front of it, or the URL as an argument
// of its own after the name.
const URL_MISTYPES: readonly Mistype[] = [
  (password) => [`postgres://u:${password}@h/db`],
  (password) => [`postgres://u:${password}@h/db?sslmode=require`],
  (password) => [`postgresql://u:${password}==@h/db`],
  (password) => [`wh=postgres://u:${password}@h/db?sslmode=require`],
  (password) => [`wh=env:postgres://u:${password}@h/db`],
  (password) => [`wh=op://postgres://u:${password}@h/db`],
  (password) => [`wh=op://u:${password}@h/db/x`],
  (password) => [`wh=keychain:postgres://u:${password}@h/db`],
  (password) => [`--url=postgres://u:${password}@h/db`],
  (password) => ["wh", `postgres://u:${password}@h/db`],
  (password) => ["wh=", `postgres://u:${password}@h/db`],
];

// Shapes that hold the password alone, which a refusal must not quote either.
const BARE_MISTYPES: readonly Mistype[] = [
  (password) => [password],
  (password) => [`${password}==`],
  (password) => [`wh=${password}`],
  (password) => [`wh=env:${password}`],
  (password) => [`wh=op://${password}`],
  (password) => [`wh=keychain:${password}`],
  (password) => [`wh=keychain:service/${password}`],
  (password) => [`${password}=env:WAREHOUSE_URL`],
  (password) => ["wh=env:WAREHOUSE_URL", password],
  (password) => ["wh=env:WAREHOUSE_URL", `--password=${password}`],
];

// The usage refusal of `--db args...`, or null for arguments that parse.
function dbRefusal(args: readonly string[]): string | null {
  try {
    parseInvocation(["run", ...JAR_FLAGS, "--db", ...args, "--", "true"]);
    return null;
  } catch (error) {
    if (error instanceof StageError && error.stage === "usage") {
      return error.message;
    }
    throw error;
  }
}

function quotes(refusal: string, password: string): boolean {
  return refusal.includes(password) || refusal.includes(MARK);
}

describe("parseInvocation refusing a --db that holds a password", () => {
  it("words no refusal with the mark that brackets each password", () => {
    expect(USAGE.includes(MARK)).toBe(false);
  });

  it("refuses every shape that holds a connection URL, quoting no part of the password", () => {
    fc.assert(
      fc.property(PASSWORD, fc.constantFrom(...URL_MISTYPES), (password, mistype) => {
        const refusal = dbRefusal(mistype(password));
        return refusal !== null && !quotes(refusal, password);
      }),
    );
  });

  it("quotes no part of the password when it refuses the password alone", () => {
    fc.assert(
      fc.property(PASSWORD, fc.constantFrom(...BARE_MISTYPES), (password, mistype) => {
        const refusal = dbRefusal(mistype(password));
        return refusal === null || !quotes(refusal, password);
      }),
    );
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
            content: null,
            databases: [],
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
