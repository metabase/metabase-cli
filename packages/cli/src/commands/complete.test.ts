import { chmodSync, writeFileSync } from "node:fs";

import { runCommand } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";

import { profilesFilePath, readProfileCredential, writeProfile } from "../core/auth/storage";
import {
  setupTempConfigHome,
  type TempConfigHome,
  UNREACHABLE_TARGET,
} from "../core/auth/temp-config-home";
import { ENV_DISABLE_KEYRING } from "../core/env";
import main from "../main";
import { normalizeArgv } from "./command-line";

const NO_ACCESS_FILE_MODE = 0o000;
const OWNER_FILE_MODE = 0o600;

// Every keychain entry the run opens is counted, so a test can show a Tab opened none.
const hoisted = vi.hoisted(() => ({
  store: new Map<string, string>(),
  controls: { broken: false },
  opened: 0,
}));

vi.mock("@napi-rs/keyring", async () => {
  const { createKeyringMockModule } = await import("../core/auth/keyring-mock");
  const { Entry } = createKeyringMockModule(hoisted);
  return {
    Entry: class extends Entry {
      constructor(service: string, account: string) {
        super(service, account);
        hoisted.opened += 1;
      }
    },
  };
});

interface CommandRun {
  // What the completer printed, one line per call.
  lines: string[];
  // What the command wrote to stdout itself.
  stdout: string;
  stderr: string;
}

function runComplete(rawArgs: readonly string[]): Promise<CommandRun> {
  return runMain(["complete", ...rawArgs]);
}

async function runMain(rawArgs: readonly string[]): Promise<CommandRun> {
  const lines: string[] = [];
  const stdout: string[] = [];
  const stderr: string[] = [];
  vi.spyOn(console, "log").mockImplementation((line: unknown) => {
    lines.push(String(line));
  });
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
  try {
    await runCommand(main, { rawArgs: [...rawArgs] });
  } finally {
    vi.restoreAllMocks();
  }
  return { lines, stdout: stdout.join(""), stderr: stderr.join("") };
}

async function complete(words: readonly string[]): Promise<string[]> {
  return (await runComplete(["--", ...words])).lines;
}

// Each line up to its tab: the candidates without their descriptions, then the directive line.
function candidates(lines: readonly string[]): string[] {
  return lines.map((line) => {
    const tab = line.indexOf("\t");
    return tab === -1 ? line : line.slice(0, tab);
  });
}

// Any value but "1" leaves the keychain on.
const KEYRING_ENABLED = "0";

const DB_SUBCOMMANDS = [
  "list",
  "get",
  "schemas",
  "schema-tables",
  "sync-schema",
  "rescan-values",
  "set-data-actions",
  ":4",
];

describe("complete -- <words>", () => {
  let home: TempConfigHome;
  let previousExitCode: typeof process.exitCode;

  beforeEach(() => {
    home = setupTempConfigHome();
    hoisted.store.clear();
    hoisted.opened = 0;
    previousExitCode = process.exitCode;
    process.exitCode = undefined;
  });

  afterEach(() => {
    home.cleanup();
    process.exitCode = previousExitCode;
  });

  it("offers the root commands a prefix can still name, with their descriptions", async () => {
    expect(await complete(["da"])).toEqual([
      "dashboard\tManage dashboards",
      "data-action\tManage data actions",
      "data-app\tManage data apps",
      ":4",
    ]);
  });

  it("offers a command's flags under their kebab-case names, with their descriptions", async () => {
    expect(await complete(["uuid", "--"])).toEqual([
      "--format\tauto | json | text",
      "--json\tShorthand for `--format json`",
      "--full\tReturn the full object instead of the compact one",
      "--fields\tComma-separated dot-paths to keep; can't be used with `--full`",
      "--max-bytes\tOutput size cap; 0 disables",
      "--count\tHow many UUIDs to mint (max 10000)",
      ":4",
    ]);
  });

  it("offers no camelCase spelling among card list's flags", async () => {
    expect(candidates(await complete(["card", "list", "--"]))).toEqual([
      "--format",
      "--json",
      "--full",
      "--fields",
      "--max-bytes",
      "--limit",
      "--offset",
      "--profile",
      "--url",
      "--api-key",
      "--worktree",
      "--skip-preflight",
      "--filter",
      "--model-id",
      ":4",
    ]);
  });

  it("offers the allowed values of --format", async () => {
    expect(await complete(["card", "list", "--format", ""])).toEqual([
      "auto\t",
      "json\t",
      "text\t",
      ":4",
    ]);
  });

  it("offers saved profile names after --profile and -p without opening the keychain, which a credential read opens", async () => {
    // The deprecated spelling is read only when this one is unset, so the keychain is on, and
    // the counter counts, wherever the tests run.
    process.env[ENV_DISABLE_KEYRING] = KEYRING_ENABLED;
    await writeProfile(UNREACHABLE_TARGET, "prod");
    await writeProfile(UNREACHABLE_TARGET, "staging");
    hoisted.opened = 0;

    const long = await complete(["card", "list", "--profile", ""]);
    const short = await complete(["card", "list", "-p", "st"]);
    const openedByTabs = hoisted.opened;
    await readProfileCredential("prod");
    const openedByCredentialRead = hoisted.opened - openedByTabs;

    expect({ long, short, openedByTabs, openedByCredentialRead }).toEqual({
      long: ["prod\t", "staging\t", ":4"],
      short: ["staging\t", ":4"],
      openedByTabs: 0,
      openedByCredentialRead: 1,
    });
  });

  it("answers the error directive alone, and fails as before, when the profiles file is not JSON", async () => {
    await writeProfile(UNREACHABLE_TARGET, "prod");
    writeFileSync(profilesFilePath(), "not json");

    const run = await runComplete(["--", "card", "list", "--profile", ""]);

    expect({ lines: run.lines, stdout: run.stdout, exitCode: process.exitCode }).toEqual({
      lines: [],
      stdout: ":1\n",
      exitCode: 2,
    });
    expect(run.stderr).toContain(
      `{"ok":false,"error":{"category":"config","code":"usage.invalid-value","message":"${profilesFilePath()} is not valid JSON","remedies":[],"exitCode":2}}`,
    );
  });

  it("answers the error directive alone, and exits 2, when the profiles file can't be read", async () => {
    await writeProfile(UNREACHABLE_TARGET, "prod");
    chmodSync(profilesFilePath(), NO_ACCESS_FILE_MODE);

    const run = await runComplete(["--", "card", "list", "--profile", ""]);
    chmodSync(profilesFilePath(), OWNER_FILE_MODE);

    expect({ lines: run.lines, stdout: run.stdout, exitCode: process.exitCode }).toEqual({
      lines: [],
      stdout: ":1\n",
      exitCode: 2,
    });
    expect(run.stderr).toContain(`"message":"${profilesFilePath()} could not be read (EACCES)"`);
  });

  it("descends through a command alias as through its name", async () => {
    const alias = candidates(await complete(["database", ""]));
    const name = candidates(await complete(["db", ""]));

    expect({ alias, name }).toEqual({ alias: DB_SUBCOMMANDS, name: DB_SUBCOMMANDS });
  });

  it("reads a leading --profile's value as its value when it is named like a command", async () => {
    expect(candidates(await complete(["--profile", "card", "skills", ""]))).toEqual([
      "list",
      "get",
      "path",
      ":4",
    ]);
  });

  it("takes no value after a boolean flag", async () => {
    expect(await complete(["db", "set-data-actions", "--json", "2", ""])).toEqual([
      "true\t",
      "false\t",
      ":4",
    ]);
  });

  it("takes a value after a flag typed in camelCase", async () => {
    expect(await complete(["transform-job", "set-active", "--maxBytes", "5", ""])).toEqual([
      "true\t",
      "false\t",
      ":4",
    ]);
  });

  it("reads a typed negation and an inline value as the flags citty binds", async () => {
    expect(
      await complete(["transform-job", "set-active", "--no-skip-preflight", "--format=json", ""]),
    ).toEqual(["true\t", "false\t", ":4"]);
  });

  it("offers --no- only for a boolean flag that is on by default", async () => {
    const onByDefault = await complete(["git-sync", "import", "--no"]);
    const offByDefault = await complete(["uuid", "--no"]);

    expect({ onByDefault, offByDefault }).toEqual({
      onByDefault: ["--no-wait\tPoll the task until it ends", ":4"],
      offByDefault: [":4"],
    });
  });

  it.each([
    [
      ["collection", "items", "root", "--pinned-state"],
      ["all", "is_pinned", "is_not_pinned"],
    ],
    [
      ["dependency", "broken", "--sort-column"],
      ["name", "location", "view-count"],
    ],
    [
      ["dependency", "broken", "--sort-direction"],
      ["asc", "desc"],
    ],
    [
      ["dependency", "unreferenced", "--sort-column"],
      ["name", "location", "dependents-with-errors", "dependents-errors"],
    ],
    [
      ["dependency", "unreferenced", "--sort-direction"],
      ["asc", "desc"],
    ],
    [["table", "get", "1", "--include"], ["fields"]],
    [
      ["table", "list", "--visibility-type"],
      ["hidden", "technical", "cruft"],
    ],
    [
      ["table", "list", "--data-layer"],
      ["final", "internal", "hidden", "gold", "silver", "bronze", "copper"],
    ],
    [
      ["table", "list", "--data-source"],
      ["unknown", "ingested", "metabase-transform", "transform", "source-data", "upload"],
    ],
    [
      ["db", "get", "1", "--include"],
      ["tables", "tables.fields"],
    ],
    [["db", "list", "--include"], ["tables"]],
  ])("offers the allowed values of an optional filter: %j", async (words, values) => {
    expect(candidates(await complete([...words, ""]))).toEqual([...values, ":4"]);
  });

  it("offers the allowed values of a positional", async () => {
    expect(candidates(await complete(["field", "set-sensitivity", "5", ""]))).toEqual([
      "SEC_KEY",
      "SYS_TELEMETRY",
      "PHI",
      "BIO_GEN",
      "PCI_FIN",
      "SENS_PERS",
      "PII",
      "CORP_IP",
      "BIZ_CONF",
      "PUBLIC",
      "none",
      ":4",
    ]);
  });

  it("answers only the default directive on a --file value, after the flag and inside it", async () => {
    const separate = await runComplete(["--", "card", "create", "--file", "./"]);
    const inline = await runComplete(["--", "upload", "csv", "--file=./"]);

    expect({ separate, inline }).toEqual({
      separate: { lines: [], stdout: ":0\n", stderr: "" },
      inline: { lines: [], stdout: ":0\n", stderr: "" },
    });
  });

  it("completes the value of a flag that takes no path as before, beside --file", async () => {
    expect(await runComplete(["--", "upload", "csv", "--collection", ""])).toEqual({
      lines: [":4"],
      stdout: "",
      stderr: "",
    });
  });

  it("offers the flags of the subcommand that skills and auth run by default", async () => {
    const skills = await complete(["skills", "--j"]);
    const auth = await complete(["auth", "--u"]);

    expect({ skills, auth }).toEqual({
      skills: ["--json\tShorthand for `--format json`", ":4"],
      auth: [
        "--url\tMetabase URL, including any subpath the instance is served under (`https://example.com/metabase`)",
        ":4",
      ],
    });
  });

  it("offers the shells complete prints a script for", async () => {
    expect(await complete(["complete", ""])).toEqual([
      "bash\t",
      "zsh\t",
      "fish\t",
      "powershell\t",
      ":4",
    ]);
  });
});

describe("complete <shell>", () => {
  it("prints the script for the shell named", async () => {
    const run = await runComplete(["fish"]);
    const [firstLine] = run.lines.join("\n").split("\n");

    expect({ firstLine, stderr: run.stderr }).toEqual({
      firstLine: "# fish completion for mb -*- shell-script -*-",
      stderr: "",
    });
  });

  it("refuses a shell it has no script for with a ConfigError (exit 2)", async () => {
    const previousExitCode = process.exitCode;
    try {
      const run = await runComplete(["pwsh"]);

      expect({
        lines: run.lines,
        error: parseJson(run.stderr, z.unknown(), { source: "stderr" }),
        exitCode: process.exitCode,
      }).toEqual({
        lines: [],
        error: {
          ok: false,
          error: {
            category: "config",
            code: "usage.invalid-value",
            message: 'invalid shell: "pwsh" (expected one of: bash, zsh, fish, powershell)',
            remedies: [],
            exitCode: 2,
          },
        },
        exitCode: 2,
      });
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  it("refuses a word after the shell that reads as a negative number (exit 2)", async () => {
    const previousExitCode = process.exitCode;
    try {
      const run = await runMain(await normalizeArgv(main, ["complete", "zsh", "-5"]));

      expect({
        lines: run.lines,
        stdout: run.stdout,
        error: parseJson(run.stderr, z.unknown(), { source: "stderr" }),
        exitCode: process.exitCode,
      }).toEqual({
        lines: [],
        stdout: "",
        error: {
          ok: false,
          error: {
            category: "config",
            code: "usage.invalid-value",
            message:
              'unexpected argument: "-5" (this command takes <shell>; quote an argument that contains spaces)',
            remedies: [],
            exitCode: 2,
          },
        },
        exitCode: 2,
      });
    } finally {
      process.exitCode = previousExitCode;
    }
  });
});
