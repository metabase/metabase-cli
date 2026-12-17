import { type CommandDef, defineCommand } from "citty";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { errorMessage } from "@metabase/client/errors";
import { type MethodKey, methodRequirements } from "@metabase/client/version/requirements";

import { repeatableFlag } from "../commands/flags";
import { defineCommandGroup } from "../commands/group";
import { assertScriptCommands } from "../commands/guide-commands";
import { defineMetabaseCommand } from "../commands/runtime";
import { loadAllSkills } from "../core/skills";
import main from "../main";
import { hintedArg, resolveCitty } from "./citty";
import { getMetabaseAugment } from "./command-augment";
import { buildHelpEntry, buildHelpIndex, CLI_NAME, resolveCommandPath } from "./command-help";
import type { CommandHelpEntry, CommandHelpIndex } from "./command-help";

describe("buildHelpIndex", () => {
  it("walks lazy subCommands into full-path index entries", async () => {
    const leaf = defineMetabaseCommand({
      meta: { name: "leaf", description: "a leaf" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });
    const group = defineCommand({
      meta: { name: "group", description: "a group" },
      subCommands: { leaf: () => Promise.resolve(leaf) },
    });
    const root = defineCommand({
      meta: { name: "root", description: "root" },
      subCommands: { group: () => Promise.resolve(group) },
    });

    const index = await buildHelpIndex(root, []);

    expect(index).toEqual({
      description: "root",
      skills: [],
      commands: [{ command: "group leaf", description: "a leaf" }],
    });
  });

  it("skips commands marked meta.hidden = true (and their subtrees)", async () => {
    const visible = defineMetabaseCommand({
      meta: { name: "visible", description: "visible" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });
    const hidden = defineMetabaseCommand({
      meta: { name: "hidden", description: "hidden", hidden: true },
      requires: [],
      args: {},
      run() {
        return;
      },
    });
    const root = defineCommand({
      meta: { name: "root" },
      subCommands: {
        visible: () => Promise.resolve(visible),
        hidden: () => Promise.resolve(hidden),
      },
    });

    const index = await buildHelpIndex(root, []);

    expect(index).toEqual({
      description: null,
      skills: [],
      commands: [{ command: "visible", description: "visible" }],
    });
  });

  it("lists a leaf that declares no description as null rather than an empty sentence", async () => {
    const leaf = defineCommand({
      meta: { name: "leaf" },
      args: {},
      run() {
        return;
      },
    });
    const root = defineCommand({
      meta: { name: "root", description: "root" },
      subCommands: { leaf: () => Promise.resolve(leaf) },
    });

    const index = await buildHelpIndex(root, []);

    expect(index).toEqual({
      description: "root",
      skills: [],
      commands: [{ command: "leaf", description: null }],
    });
  });

  it("carries a group's details", async () => {
    const leaf = defineCommand({ meta: { name: "leaf", description: "a leaf" }, run() {} });
    const group = defineCommandGroup({
      name: "group",
      description: "a group",
      details: "how the group's ids read",
      subCommands: { leaf: () => Promise.resolve(leaf) },
    });

    const index = await buildHelpIndex(group, ["group"]);

    expect(index).toEqual({
      description: "a group",
      details: "how the group's ids read",
      skills: [],
      commands: [{ command: "group leaf", description: "a leaf" }],
    });
  });

  it("lists a group's details before its skills and commands", async () => {
    const leaf = defineCommand({ meta: { name: "leaf", description: "a leaf" }, run() {} });
    const group = defineCommandGroup({
      name: "group",
      description: "a group",
      details: "how the group's ids read",
      subCommands: { leaf: () => Promise.resolve(leaf) },
    });

    const index = await buildHelpIndex(group, ["group"]);

    expect(Object.keys(index)).toEqual(["description", "details", "skills", "commands"]);
  });
});

describe("buildHelpEntry", () => {
  it("converts citty args to entries with type, required, default, alias, options", async () => {
    const leaf = defineMetabaseCommand({
      meta: { name: "leaf", description: "leaf" },
      requires: [],
      args: {
        flag: { type: "string", description: "a flag", alias: "f" },
        toggle: { type: "boolean", description: "toggle", default: false },
        token: { type: "positional", description: "tok", required: true },
        mode: { type: "enum", options: ["a", "b"], description: "mode" },
      },
      run() {
        return;
      },
    });

    const entry = await buildHelpEntry(leaf, ["leaf"]);

    expect(entry.args).toEqual([
      {
        name: "flag",
        type: "string",
        required: false,
        description: "a flag",
        alias: ["f"],
      },
      {
        name: "toggle",
        type: "boolean",
        required: false,
        description: "toggle",
        default: false,
      },
      {
        name: "token",
        type: "positional",
        required: true,
        description: "tok",
      },
      {
        name: "mode",
        type: "enum",
        required: false,
        description: "mode",
        options: ["a", "b"],
      },
    ]);
  });

  it("leaves a flag's missing-value hint out of its entry", async () => {
    const leaf = defineMetabaseCommand({
      meta: { name: "leaf", description: "leaf" },
      requires: [],
      args: {
        sql: hintedArg({ type: "string", description: "SQL to run" }, "pass the SQL itself"),
      },
      run() {
        return;
      },
    });

    const entry = await buildHelpEntry(leaf, ["leaf"]);

    expect(entry.args).toEqual([
      { name: "sql", type: "string", required: false, description: "SQL to run" },
    ]);
  });

  it("says a repeatable flag repeats in its description", async () => {
    const leaf = defineMetabaseCommand({
      meta: { name: "leaf", description: "leaf" },
      requires: [],
      args: { file: repeatableFlag({ type: "string", description: "A file to send" }) },
      run() {
        return;
      },
    });

    const entry = await buildHelpEntry(leaf, ["leaf"]);

    expect(entry.args).toEqual([
      { name: "file", type: "string", required: false, description: "A file to send; repeatable" },
    ]);
  });

  it("forwards examples and leaves both schemas to mb schema for metabase commands", async () => {
    const leaf = defineMetabaseCommand({
      meta: { name: "leaf", description: "leaf" },
      requires: [],
      args: {},
      outputSchema: z.object({ ok: z.boolean(), name: z.string() }),
      examples: ["root leaf --json"],
      run() {
        return;
      },
    });

    const entry = await buildHelpEntry(leaf, ["group", "leaf"]);

    expect(entry).toEqual({
      command: "group leaf",
      description: "leaf",
      skills: [],
      examples: ["root leaf --json"],
      args: [],
      requires: { methods: [], features: [] },
    });
  });

  it("forwards details for metabase commands that declare it and omits the key otherwise", async () => {
    const withDetails = defineMetabaseCommand({
      meta: { name: "with", description: "short" },
      requires: [],
      args: {},
      details: "the long per-command knowledge",
      run() {
        return;
      },
    });
    const without = defineMetabaseCommand({
      meta: { name: "without", description: "short" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });

    const withEntry = await buildHelpEntry(withDetails, ["with"]);
    const withoutEntry = await buildHelpEntry(without, ["without"]);

    expect(withEntry.details).toBe("the long per-command knowledge");
    expect("details" in withoutEntry).toBe(false);
  });

  it("forwards declared skill pointers and defaults to an empty array otherwise", async () => {
    const withSkills = defineMetabaseCommand({
      meta: { name: "with", description: "short" },
      requires: [],
      args: {},
      skills: [{ skill: "mbql", purpose: "author the dataset_query" }],
      run() {
        return;
      },
    });
    const without = defineMetabaseCommand({
      meta: { name: "without", description: "short" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });

    const withEntry = await buildHelpEntry(withSkills, ["with"]);
    const withoutEntry = await buildHelpEntry(without, ["without"]);

    expect(withEntry.skills).toEqual([{ skill: "mbql", purpose: "author the dataset_query" }]);
    expect(withoutEntry.skills).toEqual([]);
  });

  it("builds a minimal entry for a raw defineCommand leaf without an augment", async () => {
    const leaf = defineCommand({
      meta: { name: "leaf", description: "raw" },
      args: {},
      run() {
        return;
      },
    });

    const entry = await buildHelpEntry(leaf, ["leaf"]);

    expect(entry).toEqual({
      command: "leaf",
      description: "raw",
      skills: [],
      examples: [],
      args: [],
      requires: null,
    });
  });

  it("reports a leaf that declares no description as null rather than an empty sentence", async () => {
    const leaf = defineCommand({
      meta: { name: "leaf" },
      args: {},
      run() {
        return;
      },
    });

    const entry = await buildHelpEntry(leaf, ["leaf"]);

    expect(entry).toEqual({
      command: "leaf",
      description: null,
      skills: [],
      examples: [],
      args: [],
      requires: null,
    });
  });
});

const ALL_COMMANDS = [
  "auth login",
  "auth status",
  "auth list",
  "auth logout",
  "db list",
  "db get",
  "db schemas",
  "db schema-tables",
  "db sync-schema",
  "db rescan-values",
  "db set-data-actions",
  "table list",
  "table get",
  "table fields",
  "table fks",
  "table update",
  "table sync-schema",
  "table rescan-values",
  "table discard-values",
  "table bulk-edit",
  "table bulk-sync-schema",
  "table bulk-rescan-values",
  "table bulk-discard-values",
  "field get",
  "field values",
  "field summary",
  "field update",
  "field search",
  "field remapping",
  "field set-sensitivity",
  "upload csv",
  "upload append",
  "upload replace",
  "content-translation download",
  "content-translation upload",
  "card list",
  "card get",
  "card query",
  "card alerts",
  "card create",
  "card update",
  "card verify",
  "card archive",
  "dashboard list",
  "dashboard get",
  "dashboard cards",
  "dashboard parameter-values",
  "dashboard subscriptions",
  "dashboard create",
  "dashboard update",
  "dashboard update-dashcard",
  "dashboard copy",
  "dashboard verify",
  "dashboard archive",
  "subscription list",
  "subscription get",
  "subscription create",
  "subscription update",
  "subscription archive",
  "data-action list",
  "data-action get",
  "data-action create",
  "data-action update",
  "data-action archive",
  "data-action delete",
  "data-action execute",
  "data-app scaffold",
  "data-app sdk-version",
  "data-app list",
  "data-app get",
  "data-app generate-schema",
  "data-app generate-queries",
  "data-app generate-actions",
  "data-app set-enabled",
  "http-action test",
  "http-service list",
  "http-service values",
  "http-service set-value",
  "http-service rename-value",
  "http-service unset-value",
  "http-service delete-value",
  "api-key list",
  "api-key create",
  "api-key delete",
  "alert list",
  "alert get",
  "alert create",
  "alert update",
  "alert send",
  "alert archive",
  "collection list",
  "collection get",
  "collection items",
  "collection tree",
  "collection create",
  "collection update",
  "collection archive",
  "library get",
  "library create",
  "library publish",
  "library unpublish",
  "document list",
  "document get",
  "document create",
  "document update",
  "document copy",
  "document archive",
  "glossary list",
  "glossary create",
  "glossary update",
  "glossary delete",
  "group list",
  "group create",
  "group update",
  "group delete",
  "transform list",
  "transform get",
  "transform dependencies",
  "transform create",
  "transform update",
  "transform delete",
  "transform delete-table",
  "transform run",
  "transform cancel",
  "transform get-run",
  "transform runs",
  "transform-index list",
  "transform-job list",
  "transform-job get",
  "transform-job create",
  "transform-job update",
  "transform-job delete",
  "transform-job run",
  "transform-job transforms",
  "transform-job set-active",
  "transform-tag list",
  "transform-tag create",
  "transform-tag update",
  "transform-tag delete",
  "test list",
  "test get",
  "test create",
  "test update",
  "test delete",
  "test run",
  "test runs",
  "test get-run",
  "test coverage",
  "test-fixture list",
  "test-fixture get",
  "test-fixture create",
  "test-fixture update",
  "test-fixture delete",
  "test-suite list",
  "test-suite get",
  "test-suite create",
  "test-suite update",
  "test-suite delete",
  "test-suite run",
  "test-suite runs",
  "ci run",
  "lint",
  "setting list",
  "setting get",
  "setting set",
  "search",
  "open",
  "serialization lint",
  "serialization normalize",
  "serialization external-query",
  "serialization instance-query",
  "serialization import",
  "git-sync status",
  "git-sync is-dirty",
  "git-sync has-remote-changes",
  "git-sync dirty",
  "git-sync current-task",
  "git-sync cancel-task",
  "git-sync wait",
  "git-sync import",
  "git-sync export",
  "git-sync export-preflight",
  "git-sync stash",
  "git-sync branches",
  "git-sync create-branch",
  "git-sync add-collection",
  "git-sync remove-collection",
  "workspace list",
  "workspace get",
  "workspace delete",
  "workspace current",
  "worktree list",
  "worktree get",
  "worktree create",
  "worktree delete",
  "worktree checkout",
  "setup",
  "snippet list",
  "snippet get",
  "snippet create",
  "snippet update",
  "snippet archive",
  "segment list",
  "segment get",
  "segment create",
  "segment update",
  "segment archive",
  "measure list",
  "measure get",
  "measure create",
  "measure update",
  "measure archive",
  "dependency graph",
  "dependency dependents",
  "dependency broken",
  "dependency unreferenced",
  "dependency breaking",
  "timeline list",
  "timeline get",
  "timeline events",
  "timeline create",
  "timeline update",
  "timeline archive",
  "timeline delete",
  "timeline-event get",
  "timeline-event create",
  "timeline-event update",
  "timeline-event archive",
  "timeline-event delete",
  "eid",
  "query",
  "schema",
  "uuid",
  "nano-id",
  "upgrade",
  "doctor",
  "skills list",
  "skills get",
  "skills path",
  "complete",
];

const BODY_COMMANDS = [
  "table update",
  "table bulk-edit",
  "field update",
  "card create",
  "card update",
  "dashboard create",
  "dashboard update",
  "dashboard update-dashcard",
  "subscription create",
  "subscription update",
  "data-action create",
  "data-action update",
  "data-action execute",
  "api-key create",
  "alert create",
  "alert update",
  "collection create",
  "collection update",
  "document create",
  "document update",
  "glossary create",
  "glossary update",
  "group create",
  "group update",
  "transform create",
  "transform update",
  "transform-job create",
  "transform-job update",
  "transform-tag create",
  "transform-tag update",
  "test create",
  "test update",
  "test-fixture create",
  "test-fixture update",
  "test-suite create",
  "test-suite update",
  "serialization external-query",
  "serialization instance-query",
  "setup",
  "snippet create",
  "snippet update",
  "segment create",
  "segment update",
  "measure create",
  "measure update",
  "timeline create",
  "timeline update",
  "timeline-event create",
  "timeline-event update",
  "eid",
  "query",
];

function requiresOf(method: MethodKey): CommandHelpEntry["requires"] {
  return { methods: [method], features: Array.from(methodRequirements(method)) };
}

let cachedEntries: Promise<CommandHelpEntry[]> | null = null;

function allEntries(): Promise<CommandHelpEntry[]> {
  cachedEntries ??= Promise.all(
    ALL_COMMANDS.map(async (command) => {
      const segments = command.split(" ");
      return buildHelpEntry(await resolveCommandPath(main, segments), segments);
    }),
  );
  return cachedEntries;
}

async function exampleRefusal(example: string): Promise<string | null> {
  try {
    await assertScriptCommands(example, 1, "example", main);
    return null;
  } catch (error) {
    return `${example}: ${errorMessage(error)}`;
  }
}

describe("command tree contract", () => {
  it("indexes every leaf command", async () => {
    const index = await buildHelpIndex(main, []);
    expect(index.commands.map((entry) => entry.command)).toEqual(ALL_COMMANDS);
  });

  it("every leaf declares a description", async () => {
    const entries = await allEntries();
    const undescribed = entries
      .filter((entry) => entry.description === null)
      .map((entry) => entry.command);
    expect(entries.length).toBe(ALL_COMMANDS.length);
    expect(undescribed).toEqual([]);
  });

  it("every leaf declares examples and an output schema", async () => {
    const entries = await allEntries();
    const withoutExamples = entries
      .filter((entry) => entry.examples.length === 0)
      .map((entry) => entry.command);
    const outputSchemas = await Promise.all(
      ALL_COMMANDS.map(async (command) => {
        const augment = getMetabaseAugment(await resolveCommandPath(main, command.split(" ")));
        return { command, declared: augment !== null && augment.outputSchema !== null };
      }),
    );
    const withoutOutputSchema = outputSchemas
      .filter((entry) => !entry.declared)
      .map((entry) => entry.command);
    expect(entries.length).toBe(ALL_COMMANDS.length);
    expect({ withoutExamples, withoutOutputSchema }).toEqual({
      withoutExamples: [],
      withoutOutputSchema: [],
    });
  });

  it("shows only examples the CLI takes", async () => {
    const examples = (await allEntries()).flatMap((entry) => entry.examples);
    const refusals = await Promise.all(examples.map(exampleRefusal));
    expect(refusals.filter((refusal) => refusal !== null)).toEqual([]);
  });

  it("declares an input schema on every command that accepts a JSON body", async () => {
    const entries = await allEntries();
    const acceptingBody = entries.filter((entry) => entry.args.some((arg) => arg.name === "body"));
    const declared = await Promise.all(
      acceptingBody.map(async ({ command }) => {
        const augment = getMetabaseAugment(await resolveCommandPath(main, command.split(" ")));
        return { command, declared: augment !== null && augment.input !== null };
      }),
    );
    const withoutInputSchema = declared
      .filter((entry) => !entry.declared)
      .map((entry) => entry.command);
    expect(acceptingBody.map((entry) => entry.command)).toEqual(BODY_COMMANDS);
    expect(withoutInputSchema).toEqual([]);
  });

  it("reports the measure methods and the feature they need, and card list as baseline", async () => {
    const entries = await allEntries();
    const measureRequires = Object.fromEntries(
      entries
        .filter((entry) => entry.command.startsWith("measure "))
        .map((entry) => [entry.command, entry.requires]),
    );
    expect(measureRequires).toEqual({
      "measure list": { methods: ["measure.list"], features: ["measures"] },
      "measure get": { methods: ["measure.get"], features: ["measures"] },
      "measure create": { methods: ["measure.create"], features: ["measures"] },
      "measure update": { methods: ["measure.update"], features: ["measures"] },
      "measure archive": { methods: ["measure.archive"], features: ["measures"] },
    });

    const cardRequires = Object.fromEntries(
      entries
        .filter((entry) => entry.command === "card list")
        .map((entry) => [entry.command, entry.requires]),
    );
    expect(cardRequires).toEqual({ "card list": { methods: ["card.list"], features: [] } });
  });

  it("reports the premium feature behind every content translation command", async () => {
    const entries = await allEntries();
    const requires = Object.fromEntries(
      entries
        .filter((entry) => entry.command.startsWith("content-translation "))
        .map((entry) => [entry.command, entry.requires]),
    );
    expect(requires).toEqual({
      "content-translation download": {
        methods: ["contentTranslation.download"],
        features: ["contentTranslation"],
      },
      "content-translation upload": {
        methods: ["contentTranslation.upload"],
        features: ["contentTranslation"],
      },
    });
  });

  it("carries each transform method's requirements through to its command", async () => {
    const entries = await allEntries();
    const transformRequires = Object.fromEntries(
      entries
        .filter(
          (entry) =>
            entry.command.startsWith("transform ") || entry.command.startsWith("transform-job "),
        )
        .map((entry) => [entry.command, entry.requires]),
    );
    expect(transformRequires).toEqual({
      "transform list": requiresOf("transform.list"),
      "transform get": requiresOf("transform.get"),
      "transform dependencies": requiresOf("transform.dependencies"),
      "transform create": requiresOf("transform.create"),
      "transform update": requiresOf("transform.update"),
      "transform delete": requiresOf("transform.delete"),
      "transform run": requiresOf("transform.run"),
      "transform runs": requiresOf("transform.runPages"),
      "transform get-run": requiresOf("transform.getRun"),
      "transform cancel": requiresOf("transform.cancel"),
      "transform delete-table": requiresOf("transform.deleteTable"),
      "transform-job list": requiresOf("transformJob.list"),
      "transform-job get": requiresOf("transformJob.get"),
      "transform-job create": requiresOf("transformJob.create"),
      "transform-job update": requiresOf("transformJob.update"),
      "transform-job delete": requiresOf("transformJob.delete"),
      "transform-job run": requiresOf("transformJob.run"),
      "transform-job transforms": requiresOf("transformJob.transforms"),
      "transform-job set-active": requiresOf("transformJob.setActive"),
    });
  });

  it("declares the transform-index command's single client method", async () => {
    const entries = await allEntries();
    const requires = Object.fromEntries(
      entries
        .filter((entry) => entry.command.startsWith("transform-index "))
        .map((entry) => [entry.command, entry.requires]),
    );
    expect(requires).toEqual({
      "transform-index list": requiresOf("transformIndex.list"),
    });
  });

  it("declares each test command's client methods", async () => {
    const entries = await allEntries();
    const requires = Object.fromEntries(
      entries
        .filter((entry) => entry.command.startsWith("test "))
        .map((entry) => [entry.command, entry.requires]),
    );
    expect(requires).toEqual({
      "test list": requiresOf("dataTest.list"),
      "test get": requiresOf("dataTest.get"),
      "test create": requiresOf("dataTest.create"),
      "test update": requiresOf("dataTest.update"),
      "test delete": requiresOf("dataTest.delete"),
      "test run": requiresOf("dataTest.run"),
      "test runs": requiresOf("dataTestRun.list"),
      "test get-run": requiresOf("dataTestRun.get"),
      "test coverage": {
        methods: ["dataTest.listWithLastRun", "dependency.graph"],
        features: ["dataTestRuns", "dependencyGraph"],
      },
    });
  });

  it("advertises a --limit default on search and test runs alone, so the shared flag description stays true", async () => {
    const entries = await allEntries();
    const withDefault = Object.fromEntries(
      entries
        .map((entry) => [entry.command, entry.args.find((arg) => arg.name === "limit")] as const)
        .filter(([, limit]) => limit?.default !== undefined),
    );
    expect(withDefault).toEqual({
      search: {
        name: "limit",
        type: "string",
        required: false,
        description: "Max items to return",
        default: "20",
      },
      "test runs": {
        name: "limit",
        type: "string",
        required: false,
        description: "Max items to return",
        default: "20",
      },
    });
  });

  it("reports null requires for exactly the commands that never touch a Metabase server", async () => {
    const entries = await allEntries();
    const local = entries.filter((entry) => entry.requires === null).map((entry) => entry.command);
    expect(local.toSorted()).toEqual([
      "auth status",
      "complete",
      "data-app scaffold",
      "nano-id",
      "schema",
      "skills path",
      "upgrade",
      "uuid",
    ]);
  });
});

type HelpHeader = Omit<CommandHelpIndex, "commands">;

async function helpHeader(segments: string[]): Promise<HelpHeader> {
  const index = await buildHelpIndex(await resolveCommandPath(main, segments), segments);
  const { description, details, skills } = index;
  return details === undefined ? { description, skills } : { description, details, skills };
}

interface PlacedSkillPointer {
  command: string;
  skill: string;
}

async function skillPointersUnder(cmd: CommandDef, path: string[]): Promise<PlacedSkillPointer[]> {
  const command = [CLI_NAME, ...path].join(" ");
  const augment = getMetabaseAugment(cmd);
  const own = augment === null ? [] : augment.skills.map(({ skill }) => ({ command, skill }));
  const subCommands = await resolveCitty(cmd.subCommands);
  if (subCommands === undefined) {
    return own;
  }
  const nested = await Promise.all(
    Object.entries(subCommands).map(async ([name, lazy]) => {
      const sub = await resolveCitty(lazy);
      return sub === undefined ? [] : skillPointersUnder(sub, [...path, name]);
    }),
  );
  return [...own, ...nested.flat()];
}

describe("help content of the command tree", () => {
  it("states the test group's ref grammar and points at the data-test skill", async () => {
    expect(await helpHeader(["test"])).toEqual({
      description: "Manage data tests that check an entity's query",
      details:
        "`--id` names the entity under test for `list` and `create`, as <type>:<id>, such as transform:5, the test for `get`, `update`, `delete`, `run` and `runs`, as <type>-test:<id>, such as transform-test:7, and the entity a `coverage` report starts from, as <type>:<id>, such as data-app:1 or card:12. `<type>` is transform, card, segment, measure or action, and for `coverage` any type `mb dependency graph` takes. `create` returns the test's numeric `id`; write it as `<type>-test:<id>` for the other commands. No `mb test` command takes a test id as a positional argument; `get-run` takes a run id, not a test id, as one. The commands of an entity under test take its id only as a positional argument, never through `--id`: `mb transform get 5`, `mb card get 12`, `mb segment get 3`. `runs`, `get-run` and `coverage` need `dataTestRuns` (v66+, token transforms-testing). A bare `list` leaves out a type the server is too old to test, and fails on a server that cannot test transforms.",
      skills: [
        {
          skill: "data-test",
          purpose: "test a transform, question, model, metric, segment, measure or action",
        },
      ],
    });
  });

  it("states how a test input names a fixture and points at the data-test skill", async () => {
    expect(await helpHeader(["test-fixture"])).toEqual({
      description: "Manage test fixtures — saved input rows for data tests",
      details:
        '`--id` is the fixture\'s numeric id, from `mb test-fixture list`. A test names a fixture by its `entity_id` instead: an input `{ "table": { "name": "orders" }, "format": "fixture", "fixture_id": "<entity_id>" }` reads the fixture\'s rows as that table, as if the rows were written in the input. The fixture names no table, so one fixture can stand in for different tables in different tests. Test fixtures need `dataTestFixtures` (v66+, token transforms-testing).',
      skills: [{ skill: "data-test", purpose: "share input rows between data tests" }],
    });
  });

  it("states how a test-suite member names its test and points at the data-test skill", async () => {
    expect(await helpHeader(["test-suite"])).toEqual({
      description: "Manage test suites — sets of data tests run together",
      details:
        '`--id` is the suite\'s numeric id, from `mb test-suite list`. A member names its test by `test_type` and `test_id`, the two parts of the `<type>-test:<id>` that `mb test` takes: transform-test:7 is `{"test_type":"transform","test_id":7}`. A member can name its test by `test_type` and `test_entity_id` instead. Test suites need `testSuites` (v66+, token transforms-testing).',
      skills: [
        { skill: "data-test", purpose: "build and run test suites, and write the tests they run" },
      ],
    });
  });

  it("points the transform group at data-test between its transform and mbql skills", async () => {
    expect(await helpHeader(["transform"])).toEqual({
      description: "Manage transforms",
      skills: [
        { skill: "transform", purpose: "body shape, run-with-wait, iterate" },
        { skill: "data-test", purpose: "make sure a transform is right: write and run its tests" },
        { skill: "mbql", purpose: "MBQL source.query bodies" },
      ],
    });
  });

  it("tells the root's reader to consult a skill first, then how to read one as markdown", async () => {
    expect((await helpHeader([])).details).toBe(
      [
        "Always consult the matching skill before acting on a task: the skills are the source of truth for every workflow.",
        "When its output is not a terminal, `mb skills get` prints JSON, with each skill's markdown in an escaped string. To read a skill as markdown, add --format text: `mb skills get core --format text`.",
      ].join("\n\n"),
    );
  });

  it.each([
    [
      "test get",
      "The test, as <type>-test:<id>, such as transform-test:7; not a positional argument",
    ],
    [
      "test run",
      "The test, as <type>-test:<id>, such as transform-test:7; not a positional argument",
    ],
    [
      "test update",
      "The test, as <type>-test:<id>, such as transform-test:7; not a positional argument",
    ],
    [
      "test delete",
      "The test, as <type>-test:<id>, such as transform-test:7; not a positional argument",
    ],
    ["test runs", "Only the runs of this test, as <type>-test:<id>, such as transform-test:7"],
    ["test create", "The entity under test, as <type>:<id>, such as transform:5"],
    ["test list", "Only the tests of this entity, as <type>:<id>, such as transform:5"],
  ])("states the ref form in the --id help of mb %s", async (command, description) => {
    const segments = command.split(" ");
    const entry = await buildHelpEntry(await resolveCommandPath(main, segments), segments);
    expect(entry.args.find((arg) => arg.name === "id")?.description).toBe(description);
  });

  it("names a bundled skill in every skill pointer of the command tree", async () => {
    const bundled = new Set(loadAllSkills().map((info) => info.name));
    const pointers = await skillPointersUnder(main, []);
    expect(pointers).toContainEqual({ command: "mb", skill: "core" });
    expect(pointers.filter((pointer) => !bundled.has(pointer.skill))).toEqual([]);
  });
});
