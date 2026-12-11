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
      "--db 1 of 1: not a secret reference (env:<VAR>, op://<vault>/<item>/<field> or keychain:<service>/<account>); --db never takes the secret itself",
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
    [["up", ...JAR_FLAGS, "--", "true"], 'unknown command "up"; mb-env has one: run'],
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
    [["run", ...JAR_FLAGS, "stray", "--", "true"], "Unexpected argument 'stray'"],
  ])("refuses %j as usage: %s", (argv, message) => {
    const error = usageFailure(argv);
    // `parseArgs` words its own refusals, which differ between Node releases.
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(message);
    expect(error.message.endsWith(`\n\n${USAGE}`)).toBe(true);
  });
});

// Characters a generated password draws on: URL punctuation and base64 padding included, so a
// password can hold the `=` the name is split at and the `:`, `/` and `@` a URL is built from.
const PASSWORD_CHARACTERS = [
  ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
  ..."!$&*+-._~=:/@%?#",
];
const PASSWORD = fc.string({
  unit: fc.constantFrom(...PASSWORD_CHARACTERS),
  minLength: 8,
  maxLength: 24,
});
// The longest prefix of a password a refusal may share with it by chance is shorter than this.
const LEAK_LENGTH = 8;

// Ways a password ends up typed where `--db` wants a reference: a URL with or without a name, a
// query or base64 padding giving it an `=`, a known prefix in front of it.
const MISTYPED: ReadonlyArray<(password: string) => string> = [
  (password) => `postgres://u:${password}@h/db`,
  (password) => `postgres://u:${password}@h/db?sslmode=require`,
  (password) => `postgresql://u:${password}==@h/db`,
  (password) => password,
  (password) => `${password}==`,
  (password) => `wh=${password}`,
  (password) => `wh=postgres://u:${password}@h/db?sslmode=require`,
  (password) => `wh=env:${password}`,
  (password) => `wh=env:postgres://u:${password}@h/db`,
  (password) => `wh=op://${password}`,
  (password) => `wh=op://u:${password}@h/db/x`,
  (password) => `wh=keychain:${password}`,
  (password) => `wh=keychain:service/${password}`,
  (password) => `wh=keychain:postgres://u:${password}@h/db`,
  (password) => `${password}=env:WAREHOUSE_URL`,
];

// The usage refusal of `--db text`, or null for one parsed.
function dbRefusal(text: string): string | null {
  try {
    parseInvocation(["run", ...JAR_FLAGS, "--db", text, "--", "true"]);
    return null;
  } catch (error) {
    if (error instanceof StageError && error.stage === "usage") {
      return error.message;
    }
    throw error;
  }
}

describe("parseInvocation refusing a --db that holds a password", () => {
  it("never quotes the password, nor its first characters", () => {
    fc.assert(
      fc.property(PASSWORD, fc.constantFrom(...MISTYPED), (password, mistype) => {
        const refusal = dbRefusal(mistype(password));
        return (
          refusal === null ||
          (!refusal.includes(password) && !refusal.includes(password.slice(0, LEAK_LENGTH)))
        );
      }),
    );
  });

  it("refuses every connection URL, named or not, whatever its password", () => {
    fc.assert(
      fc.property(
        PASSWORD,
        fc.constantFrom("", "wh=", "wh=env:", "wh=op://", "wh=keychain:"),
        (password, prefix) => dbRefusal(`${prefix}postgres://u:${password}@h/db`) !== null,
      ),
    );
  });
});
