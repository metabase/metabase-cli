import { defineCommand } from "citty";
import { describe, expect, it } from "vitest";

import { ConfigError, errorMessage } from "@metabase/client/errors";

import { assertCommandLine, normalizeArgv } from "./command-line";
import { outputFlags, profileFlag } from "./flags";
import { defineCommandGroup } from "./group";
import { defineMetabaseCommand } from "./runtime";

const get = defineMetabaseCommand({
  meta: { name: "get" },
  requires: null,
  args: {
    ...profileFlag,
    verbose: { type: "boolean" },
    id: { type: "positional", required: true },
  },
  run() {
    throw new Error("a checked command must not run");
  },
});

const list = defineMetabaseCommand({
  meta: { name: "list" },
  requires: null,
  args: { all: { type: "boolean" } },
  run() {
    throw new Error("a checked command must not run");
  },
});

const root = defineCommand({
  meta: { name: "mb" },
  subCommands: {
    thing: defineCommandGroup({
      name: "thing",
      description: "Manage things",
      subCommands: { get: () => Promise.resolve(get) },
    }),
    note: defineCommandGroup({
      name: "note",
      description: "Read notes",
      defaultCommand: "list",
      subCommands: { list: () => Promise.resolve(list) },
    }),
  },
});

const GROUP_RUNS_NOTHING =
  "a command group runs nothing; name one of its commands, or ask it for --help";

describe("assertCommandLine", () => {
  it.each([
    [["thing", "get", "1", "--verbose"]],
    [["--profile", "staging", "thing", "get", "1"]],
    [["thing", "get", "-5"]],
    [["thing", "get", "--help"]],
    [["thing", "--help", "--json"]],
    [["--version"]],
    [[]],
    [["note"]],
    [["note", "--all"]],
  ])("takes a command line the CLI takes, and runs nothing: %j", async (argv) => {
    await expect(assertCommandLine(root, argv)).resolves.toBeUndefined();
  });

  it.each([
    [
      ["thang", "get", "1"],
      "unknown command: thang\nDid you mean: mb thing?\nRun mb --help to see the commands",
    ],
    [
      ["thing", "gte", "1"],
      "unknown command: thing gte\nDid you mean: mb thing get?\nAvailable: get",
    ],
    [["thing", "get", "1", "--loud"], "unknown flag: --loud"],
    [["thing", "get", "--loud", "--help"], "unknown flag: --loud"],
    [["thing", "get"], "missing argument: <id> (this command takes <id>)"],
    [
      ["thing", "get", "1", "2"],
      'unexpected argument: "2" (this command takes <id>; quote an argument that contains spaces)',
    ],
    [["thing"], GROUP_RUNS_NOTHING],
    [["thing", "--json"], GROUP_RUNS_NOTHING],
    [["thing", "--version"], GROUP_RUNS_NOTHING],
    [["note", "--loud"], "unknown flag: --loud"],
  ])("refuses a command line the CLI refuses: %j", async (argv, message) => {
    const error = await assertCommandLine(root, argv).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConfigError);
    expect(errorMessage(error)).toBe(message);
  });
});

const WORD_ARGS = {
  ...outputFlags,
  first: { type: "positional", description: "first", required: true },
  second: { type: "positional", description: "second", required: false },
} as const;

const tool = defineCommand({
  meta: { name: "tool" },
  subCommands: {
    offset: defineMetabaseCommand({
      meta: { name: "offset", description: "takes numbers" },
      requires: null,
      args: WORD_ARGS,
      run() {
        throw new Error("a checked command must not run");
      },
    }),
    words: defineMetabaseCommand({
      meta: { name: "words", description: "reads its own words" },
      requires: null,
      args: WORD_ARGS,
      readsWordsAfterSeparator: true,
      run() {
        throw new Error("a checked command must not run");
      },
    }),
  },
});

describe("assertCommandLine, on the words after `--`", () => {
  it("leaves them unchecked for a command that reads them itself", async () => {
    await expect(
      assertCommandLine(tool, ["words", "--json", "--", "card", "list", "--bogus"]),
    ).resolves.toBeUndefined();
  });

  it("refuses one beyond the positionals of any other command", async () => {
    const error = await assertCommandLine(tool, ["offset", "--", "1", "2", "3"]).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ConfigError);
    expect(errorMessage(error)).toBe(
      'unexpected argument: "3" (this command takes <first> <second>; quote an argument that contains spaces)',
    );
  });
});

describe("normalizeArgv", () => {
  it("moves a command's positionals behind a `--` when one reads as a negative number", async () => {
    expect(await normalizeArgv(tool, ["offset", "1", "--json", "-5"])).toEqual([
      "offset",
      "--json",
      "--",
      "1",
      "-5",
    ]);
  });

  it("inserts no `--` for a command that reads the words after `--` itself", async () => {
    expect(await normalizeArgv(tool, ["words", "1", "--json", "-5"])).toEqual([
      "words",
      "1",
      "--json",
      "-5",
    ]);
  });
});
