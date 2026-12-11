import { describe, expect, it } from "vitest";

import { helpCommand, helpText } from "./help";

const COMMANDS = ["run", "up", "fetch", "doctor"] as const;
const DB_LIST_EXAMPLE = "  db:\n    - Warehouse=env:WAREHOUSE_URL\n";
const CONFIG_KEYS =
  "any of the keys metabase, jar, sha256, content, db and boot-timeout,\neach set as the flag of its name sets it";

function exitCodes(text: string): string {
  return text.slice(text.indexOf("Exit codes:"));
}

describe("helpText for mb-env itself", () => {
  it("lists the commands, help, --help and --version, and the pinned releases", () => {
    const text = helpText(null);

    expect(
      [
        "  run      ",
        "  up       ",
        "  fetch    ",
        "  doctor   ",
        "  help     Show a command's help: mb-env help <command>",
        "  -h, --help     ",
        "  -V, --version  Show mb-env's version",
        "Pinned releases, for --metabase: 1.64.11, 1.65.9, 1.66.0.7-beta",
        DB_LIST_EXAMPLE,
      ].filter((line) => !text.includes(line)),
    ).toEqual([]);
  });

  it("names every exit code", () => {
    expect(exitCodes(helpText(null))).toBe(
      [
        "Exit codes:",
        "  0    ok",
        "  1    unclassified",
        "  2    usage: a bad flag or config file, or (up) a profile that exists",
        "  3    check: no Java or mb, a missing or uncached jar, a SHA-256 mismatch, no token, a ref that names no commit, or a failed doctor check",
        "  4    fetch: the download failed, or its SHA-256 differs from the pin",
        "  5    Metabase: it did not boot, failed the port proof, or exited",
        "  6    setup: setup, a database's connection, or up's mb auth login failed",
        "  7    import: the content did not load",
        "  10   <command> exited non-zero, was killed, or could not start",
        "  130  interrupted",
        "",
      ].join("\n"),
    );
  });
});

describe("helpText's --config block", () => {
  it("names every key a config may set, and shows one with boot-timeout and db's list, on each page", () => {
    const topics = [null, "run", "up", "fetch", "doctor"] as const;
    const example =
      "  metabase: 1.66.0.7-beta\n  content: git:HEAD\n  boot-timeout: 5m\n  db:\n    - Warehouse=env:WAREHOUSE_URL\n";

    expect(
      topics.map((topic) => [
        helpText(topic).includes(CONFIG_KEYS),
        helpText(topic).includes(example),
      ]),
    ).toEqual(topics.map(() => [true, true]));
  });
});

describe("helpText for each command", () => {
  it("is a page of its own for each, never mb-env's", () => {
    const pages = COMMANDS.map(helpText);

    expect(new Set([...pages, helpText(null)]).size).toBe(COMMANDS.length + 1);
    expect(pages.map((page) => page.split("\n")[0])).toEqual([
      "Usage: mb-env run (--metabase <release> | --jar <path> --sha256 <hex>) [options] -- <command> [args...]",
      "Usage: mb-env up (--metabase <release> | --jar <path> --sha256 <hex>) [options] --save-profile <name>",
      "Usage: mb-env fetch --metabase <release> [--config <file>] [--json]",
      "Usage: mb-env doctor [--metabase <release> | --jar <path> --sha256 <hex>] [--db <name>=<reference> ...]",
    ]);
  });

  it("tells run's reader the command runs without a shell, and how to run one", () => {
    const text = helpText("run");

    expect(
      [
        "not through a shell",
        '-- sh -c "mb transform list --json > transforms.json"',
        "--content git:<ref>      One commit of the git repository in the working directory",
        "env.command.start, env.command.exit or env.command.killed",
        DB_LIST_EXAMPLE,
      ].filter((line) => !text.includes(line)),
    ).toEqual([]);
  });

  it("gives up's ready and reload lines, the stop, and their events", () => {
    const text = helpText("up");

    expect(
      [
        "  --save-profile <name>    Required",
        "  mb-env: ready: mb -p <name> reaches http://127.0.0.1:<port>; pid <pid> reloads the content on SIGUSR1",
        'says "mb-env: reloaded <content> (<commit>)"',
        "removes the profile with mb auth logout, and exits 0",
        "env.ready, env.reload.start, env.reloaded or env.reload.failed",
        DB_LIST_EXAMPLE,
      ].filter((line) => !text.includes(line)),
    ).toEqual([]);
  });

  it("gives fetch's events and cache, and doctor's --config, checks and events", () => {
    const fetch = helpText("fetch");
    const doctor = helpText("doctor");

    const expected: Array<[string, string]> = [
      [fetch, "env.start, env.fetch.start, env.fetched, env.end"],
      [fetch, "The cache is $XDG_CACHE_HOME/mb-env"],
      [doctor, "                     [--config <file>] [--json]"],
      [doctor, "env.start, one env.doctor.check per check, env.end"],
      [doctor, "  java    "],
      [doctor, "  token   "],
      [doctor, "  jar     "],
      [doctor, "  mb      "],
      [doctor, "  op      "],
      [doctor, DB_LIST_EXAMPLE],
    ];

    expect(expected.filter(([text, line]) => !text.includes(line)).map(([, line]) => line)).toEqual(
      [],
    );
  });

  it("names only the exit codes each command can end with", () => {
    const codes = COMMANDS.map((command) =>
      exitCodes(helpText(command))
        .split("\n")
        .slice(1)
        .flatMap((line) =>
          line
            .trim()
            .split(" ", 1)
            .filter((code) => code !== ""),
        ),
    );

    expect(codes).toEqual([
      ["0", "1", "2", "3", "5", "6", "7", "10", "130"],
      ["0", "1", "2", "3", "5", "6", "7", "130"],
      ["0", "1", "2", "4", "130"],
      ["0", "1", "2", "3", "130"],
    ]);
  });
});

describe("helpCommand", () => {
  it("names the help a usage error points to", () => {
    expect([helpCommand(null), helpCommand("run"), helpCommand("doctor")]).toEqual([
      "mb-env --help",
      "mb-env run --help",
      "mb-env doctor --help",
    ]);
  });
});
