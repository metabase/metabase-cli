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
  type UpOptions,
  upOptions,
} from "./args";
import { helpText } from "./help";
import { StageError } from "./stage";

const SHA256 = "C9EA1D2A8E00A95FCF44EEFE8A734B4B4BDACEB83EC2721EDDFB2ED235423684";
const JAR_FLAGS = ["--jar", "metabase.jar", "--sha256", SHA256];
const JAR = { kind: "file", path: "metabase.jar", sha256: SHA256.toLowerCase() } as const;

interface HelpInvoked {
  kind: "help";
  topic: "run" | "up" | "fetch" | "doctor" | null;
}

interface VersionInvoked {
  kind: "version";
}

interface RunInvoked {
  kind: "run";
  options: RunOptions;
}

interface UpInvoked {
  kind: "up";
  options: UpOptions;
}

interface OtherInvoked {
  kind: "fetch" | "doctor";
}

type Invoked = HelpInvoked | VersionInvoked | RunInvoked | UpInvoked | OtherInvoked;

// What the arguments ask for, read and then checked as mb-env does with no config file under them.
function invoke(argv: string[]): Invoked {
  const invocation = parseInvocation(argv);
  switch (invocation.kind) {
    case "help":
    case "version": {
      return invocation;
    }
    case "run": {
      return { kind: "run", options: runOptions(invocation.settings, invocation) };
    }
    case "up": {
      return { kind: "up", options: upOptions(invocation.settings, invocation) };
    }
    case "fetch":
    case "doctor": {
      return { kind: invocation.kind };
    }
  }
}

function usageFailure(argv: string[]): StageError {
  try {
    invoke(argv);
  } catch (error) {
    if (error instanceof StageError) {
      return error;
    }
    throw error;
  }
  throw new Error(`mb-env accepted ${argv.join(" ")}`);
}

describe("parseInvocation", () => {
  it("parses a run with content, a boot timeout and the command after --", () => {
    expect(
      invoke([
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
        jar: JAR,
        content: { kind: "git", ref: "origin/main" },
        databases: [],
        bootTimeoutMs: 90_000,
        command: "mb",
        commandArgs: ["transform", "list", "--json"],
      },
    });
  });

  it("starts empty with the default boot timeout when neither is given", () => {
    expect(invoke(["run", ...JAR_FLAGS, "--", "true"])).toEqual({
      kind: "run",
      options: {
        jar: JAR,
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
      invoke([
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
        jar: JAR,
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
      "--db: not a secret reference (env:<VAR>, op://<vault>/<item>/<field> or keychain:<service>/<account>); --db never takes the secret itself",
    );
    expect(error.message).not.toContain("canary-password");
  });

  it("keeps a name with spaces inside it as typed", () => {
    const invocation = invoke([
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
    expect(invoke(["run", ...JAR_FLAGS, "--boot-timeout", "1h", "--", "mb", "--help"])).toEqual({
      kind: "run",
      options: {
        jar: JAR,
        content: null,
        databases: [],
        bootTimeoutMs: 3_600_000,
        command: "mb",
        commandArgs: ["--help"],
      },
    });
  });

  it("answers mb-env's help for no arguments, --help, -h and help", () => {
    expect([invoke([]), invoke(["--help"]), invoke(["-h"]), invoke(["help"])]).toEqual([
      { kind: "help", topic: null },
      { kind: "help", topic: null },
      { kind: "help", topic: null },
      { kind: "help", topic: null },
    ]);
  });

  it("answers a command's help for --help or -h after it, before --, and for help <command>", () => {
    expect([
      invoke(["run", "-h"]),
      invoke(["run", ...JAR_FLAGS, "--help", "--", "true"]),
      invoke(["fetch", "--help"]),
      invoke(["help", "doctor"]),
      invoke(["help", "up"]),
    ]).toEqual([
      { kind: "help", topic: "run" },
      { kind: "help", topic: "run" },
      { kind: "help", topic: "fetch" },
      { kind: "help", topic: "doctor" },
      { kind: "help", topic: "up" },
    ]);
  });

  it("answers mb-env's help, which lists help, for help --help, help -h and help help", () => {
    expect([invoke(["help", "--help"]), invoke(["help", "-h"]), invoke(["help", "help"])]).toEqual([
      { kind: "help", topic: null },
      { kind: "help", topic: null },
      { kind: "help", topic: null },
    ]);
  });

  it("answers the version for --version and -V", () => {
    expect([invoke(["--version"]), invoke(["-V"])]).toEqual([
      { kind: "version" },
      { kind: "version" },
    ]);
  });

  it.each([
    [["--", "mb", "transform", "list"], 'missing "run" before "--"'],
    [["--"], 'missing "run" before "--"'],
    [
      ["down", ...JAR_FLAGS, "--", "true"],
      "the first argument is not a command; mb-env has four: run, up, fetch, doctor",
    ],
    [
      ["postgres://u:canary@h/db", "--", "true"],
      "the first argument is not a command; mb-env has four: run, up, fetch, doctor",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh", "postgres://u:canary@h/db", "--", "true"],
      "argument 8 is not an option; mb-env takes only options before --",
    ],
    [
      ["run", ...JAR_FLAGS, "--postgres://u:canary@h/db", "--", "true"],
      "argument 6 is not an option mb-env takes",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "--canary=x", "--", "true"],
      "--db needs a value; one starting with - goes as --db=<value>",
    ],
    [["run", "--jar"], "--jar needs a value; one starting with - goes as --jar=<value>"],
    [["run", "--help=canary", "--", "true"], "--help takes no value"],
    [
      ["up", ...JAR_FLAGS, "--save-profile", "wt-a", "--", "true"],
      "up runs no command: it serves until a signal stops it; run takes -- <command>",
    ],
    [["up", ...JAR_FLAGS], "--save-profile is required"],
    [["up", ...JAR_FLAGS, "--save-profile="], "--save-profile is required"],
    [["up", "--save-profile", "wt-a", "--sha256", SHA256], "--jar is required"],
    [
      ["up", ...JAR_FLAGS, "--save-profile", "wt a"],
      '--save-profile takes up to 64 letters, digits, ".", "_" and "-", starting with a letter or digit',
    ],
    [
      ["up", ...JAR_FLAGS, "--save-profile=--yes"],
      '--save-profile takes up to 64 letters, digits, ".", "_" and "-", starting with a letter or digit',
    ],
    [
      ["run", ...JAR_FLAGS, "--save-profile", "wt-a", "--", "true"],
      "--save-profile is for up only; run hands its Metabase to <command>",
    ],
    [["run", ...JAR_FLAGS], "missing -- <command> after the options"],
    [["run", ...JAR_FLAGS, "--"], "missing -- <command> after the options"],
    [["run", ...JAR_FLAGS, "--", ""], "missing -- <command> after the options"],
    [["run", "--sha256", SHA256, "--", "true"], "--jar is required"],
    [["run", "--jar", "metabase.jar", "--", "true"], "--sha256 is required"],
    [["run", "--jar", "m.jar", "--sha256", "abc", "--", "true"], "--sha256 takes 64 hex digits"],
    [
      ["run", ...JAR_FLAGS, "--content", "git:", "--", "true"],
      "--content takes git:<ref> or file:<path>",
    ],
    [
      ["run", ...JAR_FLAGS, "--content", "file:", "--", "true"],
      "--content takes git:<ref> or file:<path>",
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "300", "--", "true"],
      "--boot-timeout must be between 1s and 24h (for example 90s, 5m or 1h)",
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "0s", "--", "true"],
      "--boot-timeout must be between 1s and 24h (for example 90s, 5m or 1h)",
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "25h", "--", "true"],
      "--boot-timeout must be between 1s and 24h (for example 90s, 5m or 1h)",
    ],
    [
      ["run", ...JAR_FLAGS, "--boot-timeout", "36000m", "--", "true"],
      "--boot-timeout must be between 1s and 24h (for example 90s, 5m or 1h)",
    ],
    [["help", "bogus"], "help takes one command: run, up, fetch, doctor"],
    [
      ["run", ...JAR_FLAGS, "--db", "env:WAREHOUSE_URL", "--", "true"],
      "--db is not <name>=<reference>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "=env:WAREHOUSE_URL", "--", "true"],
      "--db is not <name>=<reference>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", " wh=env:WAREHOUSE_URL", "--", "true"],
      "--db is not <name>=<reference>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:A", "--db", "postgres://u@h/db?a=env:B", "--", "true"],
      "--db 2 of 2 is not <name>=<reference>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:", "--", "true"],
      "--db: env: takes the name of an environment variable, as env:WAREHOUSE_URL",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:MB_API_KEY", "--", "true"],
      "--db: env: may not name one of mb's own MB_ variables",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=op://Engineering/item", "--", "true"],
      "--db: op:// takes op://<vault>/<item>/<field>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=keychain:service", "--", "true"],
      "--db: keychain: takes keychain:<service>/<account>",
    ],
    [
      ["run", ...JAR_FLAGS, "--db", "wh=env:A", "--db", "wh=env:B", "--", "true"],
      "--db 1 and 2 name the same database",
    ],
    [
      ["run", ...JAR_FLAGS, "stray", "--", "true"],
      "argument 6 is not an option; mb-env takes only options before --",
    ],
  ])("refuses %j as usage: %s", (argv, message) => {
    const error = usageFailure(argv);
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(message);
    expect(error.message).not.toContain("canary");
    // One line: a refusal never carries the help, which `mb-env <command> --help` shows.
    expect(error.message).not.toContain("\n");
  });
});

describe("parseInvocation for up", () => {
  it("parses up with the options run takes and the profile to save", () => {
    expect(
      invoke([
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
        jar: JAR,
        content: { kind: "file", path: "." },
        databases: [{ name: "Warehouse", ref: { kind: "env", variable: "WAREHOUSE_URL" } }],
        bootTimeoutMs: 120_000,
        profile: "wt-a",
      },
    });
  });

  it("answers help for up --help", () => {
    expect(invoke(["up", "--help"])).toEqual({ kind: "help", topic: "up" });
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
    const invocation = invoke(argv);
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
    invoke(["run", ...JAR_FLAGS, "--db", ...args, "--", "true"]);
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
  it("words no help with the mark that brackets each password", () => {
    const topics = [null, "run", "up", "fetch", "doctor"] as const;
    expect(topics.some((topic) => helpText(topic).includes(MARK))).toBe(false);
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
        const invocation = invoke(["run", ...JAR_FLAGS, "--", command, ...commandArgs]);
        expect(invocation).toEqual({
          kind: "run",
          options: {
            jar: JAR,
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
          const invocation = invoke([
            "run",
            ...JAR_FLAGS,
            "--boot-timeout",
            `${String(amount)}${unit}`,
            "--",
            "true",
          ]);
          expect(invocation).toEqual({
            kind: "run",
            options: {
              jar: JAR,
              content: null,
              databases: [],
              bootTimeoutMs: amount * ms,
              command: "true",
              commandArgs: [],
            },
          });
        }),
      );
      fc.assert(
        fc.property(fc.integer({ min: most + 1, max: 1_000_000_000 }), (amount) => {
          const time = `${String(amount)}${unit}`;
          expect(
            usageFailure(["run", ...JAR_FLAGS, "--boot-timeout", time, "--", "true"]).message,
          ).toBe("--boot-timeout must be between 1s and 24h (for example 90s, 5m or 1h)");
        }),
      );
    }
  });
});

describe("parseInvocation for fetch and doctor, --config and --json", () => {
  it("keeps a run's settings, its config file and --json apart from its command", () => {
    expect(
      parseInvocation([
        "run",
        "--metabase",
        "1.65.9",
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
      settings: { metabase: "1.65.9" },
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

  it("names a pinned release's jar with --metabase, for run and up alike", () => {
    expect([
      invoke(["run", "--metabase", "1.64.11", "--", "true"]),
      invoke(["up", "--metabase", "1.64.11", "--save-profile", "wt-a"]),
    ]).toEqual([
      {
        kind: "run",
        options: {
          jar: { kind: "release", release: "1.64.11" },
          content: null,
          databases: [],
          bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
          command: "true",
          commandArgs: [],
        },
      },
      {
        kind: "up",
        options: {
          jar: { kind: "release", release: "1.64.11" },
          content: null,
          databases: [],
          bootTimeoutMs: DEFAULT_BOOT_TIMEOUT_MS,
          profile: "wt-a",
        },
      },
    ]);
  });

  it.each([
    [["fetch", "--metabase", "1.65.9", "--", "true"], "fetch runs no command, so it takes no --"],
    [["fetch", ...JAR_FLAGS], "fetch takes no --jar"],
    [["doctor", "--content", "git:HEAD"], "doctor takes no --content"],
    [
      ["doctor", "--save-profile", "wt-a"],
      "--save-profile is for up only; doctor saves no profile",
    ],
    [
      ["run", "--", "true"],
      "--metabase <release>, or --jar <path> with --sha256 <hex>, is required",
    ],
    [
      ["run", "--metabase", "1.65.9", ...JAR_FLAGS, "--", "true"],
      "--metabase names a pinned jar, so it takes no --jar or --sha256",
    ],
    [
      ["run", "--metabase", "1.65", "--", "true"],
      "--metabase takes a full release, not a major.minor one, which names no one jar: one of 1.64.11, 1.65.9, 1.66.0.7-beta",
    ],
  ])("refuses %j as usage: %s", (argv, message) => {
    const error = usageFailure(argv);
    expect(error.stage).toBe("usage");
    expect(error.message).toContain(message);
  });
});

describe("runOptions with a config's db", () => {
  it("refuses a literal connection URL as --db does, without quoting it", () => {
    const password = "hunter2-config-canary";
    const invocation = parseInvocation(["run", ...JAR_FLAGS, "--", "true"]);
    if (invocation.kind !== "run") {
      throw new Error("no run");
    }
    let thrown: unknown = null;
    try {
      runOptions(
        { ...invocation.settings, db: [`postgres://admin:${password}@db.internal/prod`] },
        invocation,
      );
    } catch (error) {
      thrown = error;
    }
    expect(
      thrown instanceof StageError && [thrown.stage, thrown.message.includes(password)],
    ).toEqual(["usage", false]);
  });
});

describe("releaseToFetch", () => {
  it("answers the pinned release --metabase names", () => {
    expect(releaseToFetch({ metabase: "1.66.0.7-beta" })).toBe("1.66.0.7-beta");
  });

  it.each([
    [{}, "fetch needs --metabase <release>, or a --config that sets metabase"],
    [
      { metabase: "1.65.8" },
      "mb-env pins no jar for that --metabase release; it pins 1.64.11, 1.65.9, 1.66.0.7-beta",
    ],
  ])("refuses %j as usage: %s", (settings, message) => {
    let thrown: unknown = null;
    try {
      releaseToFetch(settings);
    } catch (error) {
      thrown = error;
    }
    expect(thrown instanceof StageError && [thrown.stage, thrown.message]).toEqual([
      "usage",
      expect.stringContaining(message),
    ]);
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

  it("refuses a literal connection URL, as a config's db may hold, without quoting it", () => {
    const password = "hunter2-doctor-canary";
    let thrown: unknown = null;
    try {
      doctorOptions({ db: [`warehouse=postgres://admin:${password}@db.internal/prod`] });
    } catch (error) {
      thrown = error;
    }
    expect(
      thrown instanceof StageError && [thrown.stage, thrown.message.includes(password)],
    ).toEqual(["usage", false]);
  });
});
