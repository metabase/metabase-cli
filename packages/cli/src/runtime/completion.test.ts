import { type ArgsDef, type CommandDef, defineCommand } from "citty";
import { afterEach, describe, expect, it, vi } from "vitest";

import { printCompletions } from "../output/completion";
import { choiceArg, pathArg } from "./citty";
import {
  type CompletionSources,
  type PreparedCompletion,
  prepareCompletion,
  type ValueReader,
} from "./completion";

// Each module the tree resolves is recorded, so a test sees exactly which ones a Tab loaded.
const loaded: string[] = [];

function lazy<T extends ArgsDef>(name: string, command: CommandDef<T>): () => CommandDef<T> {
  return () => {
    loaded.push(name);
    return command;
  };
}

const deploy = defineCommand({
  meta: { name: "deploy", description: "Deploy the app" },
  args: {
    target: { type: "string", description: "Where to deploy", alias: "t" },
    profile: { type: "string", description: "Named profile" },
    wait: { type: "boolean", description: "Wait for it", default: true },
    env: { type: "positional", description: "Environment", required: true },
  },
});

const rollback = defineCommand({ meta: { name: "rollback", description: "Roll it back" } });

const secret = defineCommand({ meta: { name: "secret", description: "Hidden", hidden: true } });

const app = defineCommand({
  meta: { name: "app", description: "Manage apps" },
  subCommands: {
    deploy: lazy("app deploy", deploy),
    rollback: lazy("app rollback", rollback),
    secret: lazy("app secret", secret),
  },
});

const apply = defineCommand({ meta: { name: "apply", description: "Apply a plan" } });

const billing = defineCommand({ meta: { name: "billing", description: "Read invoices" } });

const upload = defineCommand({
  meta: { name: "upload", description: "Upload a file" },
  args: {
    file: pathArg({ type: "string", description: "File to send" }),
    name: { type: "string", description: "Name to give it" },
    table: { type: "positional", description: "Table to fill", required: true },
    source: pathArg({ type: "positional", description: "File to read", required: true }),
  },
});

const tail = defineCommand({
  meta: { name: "tail", description: "Follow the log" },
  args: {
    level: choiceArg({ type: "string", description: "Least level shown" }, ["info", "error"]),
    profile: { type: "string", description: "Named profile" },
    out: pathArg({ type: "string", description: "File to write" }),
    color: { type: "boolean", description: "Color the lines" },
    stream: choiceArg({ type: "positional", description: "Stream to follow" }, ["app", "db"]),
  },
});

const clear = defineCommand({
  meta: { name: "clear", description: "Empty the log" },
  args: { force: { type: "boolean", description: "Skip the prompt" } },
});

const logs = defineCommand({
  meta: { name: "logs", description: "Read logs" },
  default: "tail",
  subCommands: { tail: lazy("logs tail", tail), clear: lazy("logs clear", clear) },
});

const root = defineCommand({
  meta: { name: "tool" },
  subCommands: {
    logs: lazy("logs", logs),
    app: lazy("app", app),
    apply: lazy("apply", apply),
    billing: lazy("billing", billing),
    upload: lazy("upload", upload),
  },
});

const FILE_NAMES: PreparedCompletion = { kind: "fileNames" };

const reads: string[] = [];

const readProfiles: ValueReader = async () => {
  reads.push("profile");
  return ["prod", "staging"];
};

const SOURCES: CompletionSources = {
  globalFlags: { profile: { type: "string", description: "Named profile" } },
  flagValues: new Map([["profile", readProfiles]]),
};

async function complete(words: readonly string[]): Promise<string[]> {
  const lines: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((line: unknown) => {
    lines.push(String(line));
  });
  try {
    printCompletions(await prepareCompletion(root, words, SOURCES));
  } finally {
    log.mockRestore();
  }
  return lines;
}

describe("prepareCompletion", () => {
  afterEach(() => {
    loaded.length = 0;
    reads.length = 0;
  });

  it("loads only the root subcommands the typed prefix can still name", async () => {
    const lines = await complete(["ap"]);

    expect({ lines, loaded }).toEqual({
      lines: ["app\tManage apps", "apply\tApply a plan", ":4"],
      loaded: ["app", "apply"],
    });
  });

  it("loads the group and each of its subcommands, for their descriptions, at a new word", async () => {
    const lines = await complete(["app", ""]);

    expect({ lines, loaded }).toEqual({
      lines: ["deploy\tDeploy the app", "rollback\tRoll it back", ":4"],
      loaded: ["app", "app deploy", "app rollback", "app secret"],
    });
  });

  it("loads the modules on the typed path alone when completing a leaf's flags", async () => {
    const lines = await complete(["app", "deploy", "--"]);

    expect({ lines, loaded }).toEqual({
      lines: [
        "--target\tWhere to deploy",
        "--profile\tNamed profile",
        "--wait\tWait for it",
        "--no-wait\tWait for it",
        ":4",
      ],
      loaded: ["app", "app deploy"],
    });
  });

  it("reads a flag's values only when Tab is on that flag's value", async () => {
    const onTarget = await complete(["app", "deploy", "--target", ""]);
    const readsOnTarget = [...reads];
    const onProfile = await complete(["app", "deploy", "--profile", ""]);

    expect({ onTarget, readsOnTarget, onProfile, reads }).toEqual({
      onTarget: [":4"],
      readsOnTarget: [],
      onProfile: ["prod\t", "staging\t", ":4"],
      reads: ["profile"],
    });
  });

  it("reads a leading global flag's value as its value, even when it names a command", async () => {
    const lines = await complete(["--profile", "app", "app", ""]);

    expect(lines).toEqual(["deploy\tDeploy the app", "rollback\tRoll it back", ":4"]);
  });

  it("completes a global flag's value ahead of the command", async () => {
    expect(await complete(["--profile", "st"])).toEqual(["staging\t", ":4"]);
  });

  it("asks for file names on the value of a flag that takes a path, after it and inside it", async () => {
    const separate = await prepareCompletion(root, ["upload", "--file", "./da"], SOURCES);
    const inline = await prepareCompletion(root, ["upload", "--file=./da"], SOURCES);

    expect({ separate, inline }).toEqual({ separate: FILE_NAMES, inline: FILE_NAMES });
  });

  it("completes the value of a flag that takes no path as before, beside one that does", async () => {
    expect(await complete(["upload", "--name", ""])).toEqual([":4"]);
  });

  it("asks for file names on a positional that takes a path, and not on the one before it", async () => {
    const onTable = await complete(["upload", ""]);
    const onSource = await prepareCompletion(root, ["upload", "orders", ""], SOURCES);

    expect({ onTable, onSource }).toEqual({ onTable: [":4"], onSource: FILE_NAMES });
  });

  it("offers flag names, not file names, where a positional that takes a path comes next", async () => {
    expect(await complete(["upload", "orders", "--fi"])).toEqual(["--file\tFile to send", ":4"]);
  });

  it("reads a dashed word past `--` as the positional it fills", async () => {
    expect(await prepareCompletion(root, ["upload", "--", "orders", "-in"], SOURCES)).toEqual(
      FILE_NAMES,
    );
  });

  it("offers a one-letter alias for a single dash", async () => {
    expect(await complete(["app", "deploy", "-"])).toEqual(["-t\tWhere to deploy", ":4"]);
  });

  it("offers a default subcommand's flags at its group", async () => {
    const lines = await complete(["logs", "--"]);

    expect({ lines, loaded }).toEqual({
      lines: [
        "--level\tLeast level shown",
        "--profile\tNamed profile",
        "--out\tFile to write",
        "--color\tColor the lines",
        ":4",
      ],
      loaded: ["logs", "logs tail"],
    });
  });

  it("offers a default subcommand's flag values inside --flag= at its group", async () => {
    const choices = await complete(["logs", "--level="]);
    const read = await complete(["logs", "--color", "--profile=st"]);
    const path = await prepareCompletion(root, ["logs", "--out=./"], SOURCES);

    expect({ choices, read, reads, path }).toEqual({
      choices: ["info\t", "error\t", ":4"],
      read: ["staging\t", ":4"],
      reads: ["profile"],
      path: FILE_NAMES,
    });
  });

  // citty looks for the subcommand's name in the first word that is no flag, whatever flag
  // precedes it.
  it("offers a group's subcommand names, never a default's values, after a flag typed there", async () => {
    const afterGroup = await complete(["logs", ""]);
    const afterFlag = await complete(["logs", "--level", ""]);
    const names = ["tail\tFollow the log", "clear\tEmpty the log", ":4"];

    expect({ afterGroup, afterFlag }).toEqual({ afterGroup: names, afterFlag: names });
  });

  it("offers no default subcommand's flag past a -- typed at its group", async () => {
    expect(await complete(["logs", "--", "--"])).toEqual([":4"]);
  });

  it("leaves a default subcommand unloaded past a named subcommand", async () => {
    const lines = await complete(["logs", "clear", "--"]);

    expect({ lines, loaded }).toEqual({
      lines: ["--force\tSkip the prompt", ":4"],
      loaded: ["logs", "logs clear"],
    });
  });

  // A subcommand alias is declared in the subcommand's own module, so a word that is no
  // subcommand's name is looked for among the aliases of every sibling.
  it("offers nothing past a word that names no subcommand, after loading each sibling", async () => {
    const lines = await complete(["app", "launch", ""]);

    expect({ lines, loaded }).toEqual({
      lines: [":4"],
      loaded: ["app", "app deploy", "app rollback", "app secret"],
    });
  });
});
