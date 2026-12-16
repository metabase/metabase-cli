import { defineCommand } from "citty";
import type { ArgsDef, CommandDef } from "citty";
import { assert, describe, expect, it } from "vitest";

import main from "../main";
import { resolveCommandPath } from "../runtime/command-help";
import { CodedConfigError } from "../runtime/coded-config-error";
import { asksForJson, routeArgv, unknownCommandError } from "./argv-route";

const ROOT_COMMANDS =
  "Available: auth, db, table, field, upload, content-translation, card, dashboard, subscription, data-action, data-app, api-key, alert, collection, library, document, glossary, group, transform, transform-index, transform-job, transform-tag, test, test-suite, ci, lint, setting, search, git-sync, workspace, worktree, setup, snippet, segment, measure, dependency, timeline, timeline-event, eid, query, schema, uuid, nano-id, upgrade, skills";
const CARD_COMMANDS = "Available: list, get, query, alerts, create, update, verify, archive";
const TRANSFORM_TEST_REMOVED = `unknown command: transform-test (use mb test, such as mb test list --type transform)\n${ROOT_COMMANDS}`;

async function unknownMessage(root: CommandDef, argv: readonly string[]): Promise<string> {
  const route = await routeArgv(root, argv);
  assert(route.kind === "unknown-command", "expected an unknown command");
  return route.error.message;
}

async function helpRoute(segments: string[]): Promise<Awaited<ReturnType<typeof routeArgv>>> {
  const command = await resolveCommandPath(main, segments);
  const parent =
    segments.length === 0 ? undefined : await resolveCommandPath(main, segments.slice(0, -1));
  return { kind: "help", command, parent, breadcrumb: ["mb", ...segments].join(" ") };
}

describe("routeArgv under help", () => {
  it("reads a command's own flag and its value before the verb as a flag, not a command", async () => {
    expect(await routeArgv(main, ["test", "--id", "transform-test:1", "get", "--help"])).toEqual(
      await helpRoute(["test"]),
    );
  });

  it.each([
    ["a misspelled flag", ["card", "--apikey", "SECRET", "--help"], ["card"]],
    [
      "a misspelled flag with an empty = value",
      ["card", "--apikey=", "SECRET", "--help"],
      ["card"],
    ],
    ["a global flag with an empty = value", ["card", "--api-key=", "SECRET", "--help"], ["card"]],
    ["a one-letter flag with an empty = value", ["card", "-p=", "SECRET", "--help"], ["card"]],
    ["a negated global flag", ["card", "--no-api-key", "SECRET", "--help"], ["card"]],
    ["a global flag whose value is --", ["card", "--api-key", "--", "SECRET", "--help"], ["card"]],
    ["a leading global flag with an empty = value", ["--api-key=", "SECRET", "card", "--help"], []],
    ["a help flag given as a flag's value", ["card", "--api-key", "-h", "SECRET"], ["card"]],
  ])("prints help without echoing the token after %s", async (_flag, argv, reached) => {
    expect(await routeArgv(main, argv)).toEqual(await helpRoute(reached));
  });

  it("describes the group, not a verb named like a global flag's value", async () => {
    expect(await routeArgv(main, ["card", "--format", "list", "--help"])).toEqual(
      await helpRoute(["card"]),
    );
  });

  it("describes the group when a global flag's value is an Object prototype key", async () => {
    expect(await routeArgv(main, ["card", "--format", "hasOwnProperty", "--help"])).toEqual(
      await helpRoute(["card"]),
    );
  });

  it("reads -h as a help flag, so a global flag's value stays a value", async () => {
    expect(await routeArgv(main, ["card", "--format", "json", "-h"])).toEqual(
      await helpRoute(["card"]),
    );
  });

  it("describes the verb a global flag and its value precede", async () => {
    expect(await routeArgv(main, ["card", "--format", "json", "list", "--help"])).toEqual(
      await helpRoute(["card", "list"]),
    );
  });

  it("describes the verb a leaf flag follows", async () => {
    expect(await routeArgv(main, ["test", "get", "--id", "transform-test:1", "--help"])).toEqual(
      await helpRoute(["test", "get"]),
    );
  });

  it("refuses an unknown command asked for help", async () => {
    expect(await routeArgv(main, ["transforms", "--help"])).toStrictEqual({
      kind: "unknown-command",
      error: new CodedConfigError(
        "usage.unknown-command",
        `unknown command: transforms\nDid you mean: mb transform?\n${ROOT_COMMANDS}`,
      ),
    });
  });

  it.each([
    ["--json", ["--json", "transforms", "--help"]],
    ["--no-json", ["--no-json", "transforms", "--help"]],
    ["--format=json", ["--format=json", "transforms", "--help"]],
    ["--profile=prod", ["--profile=prod", "transforms", "--help"]],
    ["-pprod", ["-pprod", "transforms", "--help"]],
  ])("refuses an unknown command after %s", async (_flag, argv) => {
    expect(await routeArgv(main, argv)).toStrictEqual({
      kind: "unknown-command",
      error: new CodedConfigError(
        "usage.unknown-command",
        `unknown command: transforms\nDid you mean: mb transform?\n${ROOT_COMMANDS}`,
      ),
    });
  });

  it("refuses an unknown command after --json below a group", async () => {
    expect(await routeArgv(main, ["card", "--json", "frob", "--help"])).toStrictEqual({
      kind: "unknown-command",
      error: new CodedConfigError(
        "usage.unknown-command",
        `unknown command: card frob\n${CARD_COMMANDS}`,
      ),
    });
  });

  it("names mb test for transform-test after a global flag that takes no value", async () => {
    expect(await routeArgv(main, ["--json", "transform-test", "--help"])).toStrictEqual({
      kind: "unknown-command",
      error: new CodedConfigError("usage.unknown-command", TRANSFORM_TEST_REMOVED),
    });
  });

  it("names mb test for transform-test when --help precedes it", async () => {
    expect(await routeArgv(main, ["--help", "transform-test"])).toStrictEqual({
      kind: "unknown-command",
      error: new CodedConfigError("usage.unknown-command", TRANSFORM_TEST_REMOVED),
    });
  });
});

describe("routeArgv off help", () => {
  it("reads a leading global flag's value as a value", async () => {
    expect(await routeArgv(main, ["--profile", "x", "card", "list"])).toEqual({ kind: "run" });
  });

  it("runs a command whose every token names a command", async () => {
    expect(await routeArgv(main, ["card", "list"])).toEqual({ kind: "run" });
  });

  it("names no successor for a removed command name below the first command", async () => {
    expect(await routeArgv(main, ["card", "transform-test"])).toStrictEqual({
      kind: "unknown-command",
      error: new CodedConfigError(
        "usage.unknown-command",
        `unknown command: card transform-test\n${CARD_COMMANDS}`,
      ),
    });
  });
});

describe("routeArgv on an unknown command", () => {
  function leaf(name: string): CommandDef {
    return defineCommand<ArgsDef>({
      meta: { name },
      args: { id: { type: "positional", required: false } },
    });
  }

  function tree(): CommandDef {
    const group = defineCommand({
      meta: { name: "foo", alias: "f" },
      subCommands: {
        bar: leaf("bar"),
        baz: leaf("baz"),
        get: leaf("get"),
        delete: leaf("delete"),
        archive: leaf("archive"),
      },
    });
    const aliased = defineCommand({
      meta: { name: "db", alias: "database" },
      subCommands: { bar: leaf("bar") },
    });
    const renamed = defineCommand({
      meta: { name: "quux" },
      subCommands: { bar: leaf("bar") },
    });
    const hidden = defineCommand({
      meta: { name: "secret", hidden: true },
      subCommands: { bar: leaf("bar") },
    });
    return defineCommand<ArgsDef>({
      meta: { name: "mb" },
      args: { profile: { type: "string" } },
      subCommands: { foo: group, db: aliased, qux: renamed, secret: hidden },
    });
  }

  it("names an unknown token at the root and lists the root's commands", async () => {
    expect(await unknownMessage(tree(), ["nope"])).toBe(
      "unknown command: nope\nAvailable: foo, db, qux",
    );
  });

  it("names the full path that failed under a group", async () => {
    expect(await unknownMessage(tree(), ["foo", "frob"])).toBe(
      "unknown command: foo frob\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("names a group by its name when it is reached by its alias", async () => {
    expect(await unknownMessage(tree(), ["f", "frob"])).toBe(
      "unknown command: foo frob\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests the nearest command at the root", async () => {
    expect(await unknownMessage(tree(), ["fooo"])).toBe(
      "unknown command: fooo\nDid you mean: mb foo?\nAvailable: foo, db, qux",
    );
  });

  it("suggests the nearest command under a group by its full path", async () => {
    expect(await unknownMessage(tree(), ["foo", "gte"])).toBe(
      "unknown command: foo gte\nDid you mean: mb foo get?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests nothing for a typo equally near several commands", async () => {
    expect(await unknownMessage(tree(), ["foo", "bat"])).toBe(
      "unknown command: foo bat\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests get for show", async () => {
    expect(await unknownMessage(tree(), ["foo", "show"])).toBe(
      "unknown command: foo show\nDid you mean: mb foo get?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests get for view", async () => {
    expect(await unknownMessage(tree(), ["foo", "view"])).toBe(
      "unknown command: foo view\nDid you mean: mb foo get?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests get for info", async () => {
    expect(await unknownMessage(tree(), ["foo", "info"])).toBe(
      "unknown command: foo info\nDid you mean: mb foo get?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("reads a verb other CLIs use without regard to case", async () => {
    expect(await unknownMessage(tree(), ["foo", "SHOW"])).toBe(
      "unknown command: foo SHOW\nDid you mean: mb foo get?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests delete for rm on a group that deletes and archives", async () => {
    expect(await unknownMessage(tree(), ["foo", "rm"])).toBe(
      "unknown command: foo rm\nDid you mean: mb foo delete?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests an alias when it is the nearest spelling", async () => {
    expect(await unknownMessage(tree(), ["databse"])).toBe(
      "unknown command: databse\nDid you mean: mb database?\nAvailable: foo, db, qux",
    );
  });

  it("spells a command by the key it is registered under", async () => {
    expect(await unknownMessage(tree(), ["qix"])).toBe(
      "unknown command: qix\nDid you mean: mb qux?\nAvailable: foo, db, qux",
    );
  });

  it("suggests the one command a typo begins", async () => {
    expect(await unknownMessage(tree(), ["foo", "arch"])).toBe(
      "unknown command: foo arch\nDid you mean: mb foo archive?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests the one command a typo begins without regard to case", async () => {
    expect(await unknownMessage(tree(), ["foo", "ARCH"])).toBe(
      "unknown command: foo ARCH\nDid you mean: mb foo archive?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests nothing for a typo that begins several commands", async () => {
    expect(await unknownMessage(tree(), ["foo", "b"])).toBe(
      "unknown command: foo b\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests a command for a typo after a global flag and its value", async () => {
    expect(await unknownMessage(tree(), ["foo", "--profile", "dev", "gte"])).toBe(
      "unknown command: foo gte\nDid you mean: mb foo get?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("names a flag no command takes, not the word after it", async () => {
    expect(await unknownMessage(tree(), ["foo", "--limt", "gte"])).toBe("unknown flag: --limt");
  });

  it("suggests a command for a typo after a flag that takes no value", async () => {
    expect(await unknownMessage(tree(), ["foo", "--json", "gte"])).toBe(
      "unknown command: foo gte\nDid you mean: mb foo get?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("suggests a command for a typo after a flag that carries its own value", async () => {
    expect(await unknownMessage(tree(), ["foo", "--profile=dev", "gte"])).toBe(
      "unknown command: foo gte\nDid you mean: mb foo get?\nAvailable: bar, baz, get, delete, archive",
    );
  });

  it("never suggests or lists a hidden command", async () => {
    expect(await unknownMessage(tree(), ["secrt"])).toBe(
      "unknown command: secrt\nAvailable: foo, db, qux",
    );
  });
});

describe("routeArgv on an unknown command of the shipped tree", () => {
  it("suggests the top-level command a typo is near", async () => {
    expect(await unknownMessage(main, ["dashbord", "list"])).toBe(
      `unknown command: dashbord\nDid you mean: mb dashboard?\n${ROOT_COMMANDS}`,
    );
  });

  it("suggests get for show and lists the card commands", async () => {
    expect(await unknownMessage(main, ["card", "show", "1"])).toBe(
      `unknown command: card show\nDid you mean: mb card get?\n${CARD_COMMANDS}`,
    );
  });

  it("suggests list for ls", async () => {
    expect(await unknownMessage(main, ["card", "ls"])).toBe(
      `unknown command: card ls\nDid you mean: mb card list?\n${CARD_COMMANDS}`,
    );
  });

  it("suggests archive for rm on a group that archives and never deletes", async () => {
    expect(await unknownMessage(main, ["card", "rm", "1"])).toBe(
      `unknown command: card rm\nDid you mean: mb card archive?\n${CARD_COMMANDS}`,
    );
  });

  it("suggests delete for rm on a group that deletes and never archives", async () => {
    expect(await unknownMessage(main, ["transform", "rm", "1"])).toBe(
      "unknown command: transform rm\nDid you mean: mb transform delete?\nAvailable: list, get, dependencies, create, update, delete, delete-table, run, cancel, get-run, runs",
    );
  });

  it("suggests delete for remove on a group that archives and deletes", async () => {
    expect(await unknownMessage(main, ["data-action", "remove", "1"])).toBe(
      "unknown command: data-action remove\nDid you mean: mb data-action delete?\nAvailable: list, get, create, update, archive, delete, execute",
    );
  });

  it("suggests copy for cp", async () => {
    expect(await unknownMessage(main, ["dashboard", "cp", "1"])).toBe(
      "unknown command: dashboard cp\nDid you mean: mb dashboard copy?\nAvailable: list, get, cards, parameter-values, subscriptions, create, update, update-dashcard, copy, verify, archive",
    );
  });

  it("suggests nothing for a verb other CLIs use on a group without this CLI's verb for it", async () => {
    expect(await unknownMessage(main, ["card", "cp", "1"])).toBe(
      `unknown command: card cp\n${CARD_COMMANDS}`,
    );
  });

  it("suggests a command's alias when the typo is nearest it", async () => {
    expect(await unknownMessage(main, ["databse", "list"])).toBe(
      `unknown command: databse\nDid you mean: mb database?\n${ROOT_COMMANDS}`,
    );
  });

  it("suggests the one command a typo begins", async () => {
    expect(await unknownMessage(main, ["dash", "list"])).toBe(
      `unknown command: dash\nDid you mean: mb dashboard?\n${ROOT_COMMANDS}`,
    );
  });

  it("suggests the one command a typo begins over a command it is nearer", async () => {
    expect(await unknownMessage(main, ["transform", "can", "5"])).toBe(
      "unknown command: transform can\nDid you mean: mb transform cancel?\nAvailable: list, get, dependencies, create, update, delete, delete-table, run, cancel, get-run, runs",
    );
  });

  it("suggests nothing for a typo that begins several commands", async () => {
    expect(await unknownMessage(main, ["data", "list"])).toBe(
      `unknown command: data\n${ROOT_COMMANDS}`,
    );
  });

  it("suggests nothing for a typo equally near several commands", async () => {
    expect(await unknownMessage(main, ["aud"])).toBe(`unknown command: aud\n${ROOT_COMMANDS}`);
  });

  it("lists a group's commands when no name is near", async () => {
    expect(await unknownMessage(main, ["card", "frob"])).toBe(
      `unknown command: card frob\n${CARD_COMMANDS}`,
    );
  });
});

describe("unknownCommandError", () => {
  it("offers no nearest name beside a removed command's successor hint", async () => {
    const get = defineCommand({ meta: { name: "get" } });
    const error = await unknownCommandError({
      token: "gte",
      parents: ["foo"],
      siblings: { get },
      successor: "use mb bar",
    });
    expect(error.message).toBe("unknown command: foo gte (use mb bar)\nAvailable: get");
  });
});

describe("asksForJson", () => {
  it.each([
    ["--json", ["transforms", "--json"]],
    ["--format json", ["transforms", "--format", "json"]],
    ["--format=json", ["transforms", "--format=json"]],
    ["--json beside an invalid --format", ["card", "--format", "list", "--help", "--json"]],
  ])("asks for JSON under %s", (_flag, rawArgs) => {
    expect(asksForJson(rawArgs)).toBe(true);
  });

  it.each([
    ["no format flag", ["transforms"]],
    ["--format text", ["transforms", "--format", "text"]],
    ["a --json after --", ["transforms", "--", "--json"]],
    ["a flag named _, which citty cannot parse", ["transforms", "--_", "--json"]],
  ])("asks for text under %s", (_flag, rawArgs) => {
    expect(asksForJson(rawArgs)).toBe(false);
  });
});
