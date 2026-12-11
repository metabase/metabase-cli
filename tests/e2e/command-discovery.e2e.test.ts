import { afterEach, assert, describe, expect, it } from "vitest";

import { parseJson } from "@metabase/client/json";

import main from "../../packages/cli/src/main";
import { resolveCitty } from "../../packages/cli/src/runtime/citty";
import { CommandHelpIndex } from "../../packages/cli/src/runtime/command-help";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";

// A command row's first name, before any `, <alias>` and the description.
const ROW_NAME = /^\s*([^,\s]+)/;

interface TaskSection {
  title: string;
  commands: string[];
}

function rowName(row: string): string {
  const name = ROW_NAME.exec(row)?.[1];
  assert(name !== undefined, `expected a command row: "${row}"`);
  return name;
}

function topCommand(command: string): string {
  const [name] = command.split(" ");
  assert(name !== undefined, "a split always yields a first word");
  return name;
}

// Each run of lines between blank lines is a section: its heading, then its command rows.
function taskSections(rows: readonly string[]): TaskSection[] {
  const sections: TaskSection[] = [];
  let current: TaskSection | null = null;
  for (const line of rows) {
    if (line === "") {
      current = null;
    } else if (current === null) {
      current = { title: line.trim(), commands: [] };
      sections.push(current);
    } else {
      current.commands.push(rowName(line));
    }
  }
  return sections;
}

describe("command discovery e2e", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function makeIsolatedConfigHome(): Promise<string> {
    const dir = await mkTempConfigHome();
    tempDirs.push(dir);
    return dir;
  }

  async function rootTaskSections(): Promise<TaskSection[]> {
    const result = await runCli({ args: ["--help"], configHome: await makeIsolatedConfigHome() });
    expect(result.exitCode, result.stderr).toBe(0);
    const lines = result.stdout.split("\n");
    const start = lines.indexOf("COMMANDS");
    const end = lines.findIndex((line) => line.startsWith("Use mb <command> --help"));
    return taskSections(lines.slice(start + 1, end));
  }

  async function helpIndex(args: readonly string[]): Promise<CommandHelpIndex> {
    const result = await runCli({ args, configHome: await makeIsolatedConfigHome() });
    expect(result.exitCode, result.stderr).toBe(0);
    return parseJson(result.stdout, CommandHelpIndex, { source: "--help --json" });
  }

  it("lists the root's commands by task group, groups and commands in order", async () => {
    expect(await rootTaskSections()).toEqual([
      { title: "Connect and set up", commands: ["auth", "setup", "upgrade"] },
      { title: "Explore and query", commands: ["search", "query", "dependency"] },
      {
        title: "Data model",
        commands: ["db", "table", "field", "upload", "library", "segment", "measure", "glossary"],
      },
      {
        title: "Content",
        commands: [
          "card",
          "dashboard",
          "document",
          "collection",
          "snippet",
          "timeline",
          "timeline-event",
        ],
      },
      {
        title: "Delivery and apps",
        commands: ["alert", "subscription", "data-app", "data-action"],
      },
      {
        title: "Transforms",
        commands: [
          "transform",
          "transform-job",
          "transform-tag",
          "test",
          "test-suite",
          "transform-index",
        ],
      },
      {
        title: "Version control and checks",
        commands: ["git-sync", "worktree", "workspace", "ci", "lint"],
      },
      { title: "Administration", commands: ["group", "api-key", "setting", "content-translation"] },
      { title: "Agent helpers", commands: ["skills", "schema", "eid", "uuid", "nano-id"] },
    ]);
  });

  it("lists every registered command as a row of the grouped root help", async () => {
    const sections = await rootTaskSections();
    const subCommands = await resolveCitty(main.subCommands);
    assert(subCommands !== undefined, "expected the root to have subcommands");

    const names = sections.flatMap((section) => section.commands);
    expect(names.toSorted()).toEqual(Object.keys(subCommands).toSorted());
  });

  it("tags every entry of the root's JSON index with its command's task group", async () => {
    const index = await helpIndex(["--help", "--json"]);

    const expected: Readonly<Record<string, string>> = {
      auth: "connect",
      setup: "connect",
      upgrade: "connect",
      search: "explore",
      query: "explore",
      dependency: "explore",
      db: "data-model",
      table: "data-model",
      field: "data-model",
      upload: "data-model",
      library: "data-model",
      segment: "data-model",
      measure: "data-model",
      glossary: "data-model",
      card: "content",
      dashboard: "content",
      document: "content",
      collection: "content",
      snippet: "content",
      timeline: "content",
      "timeline-event": "content",
      alert: "delivery",
      subscription: "delivery",
      "data-app": "delivery",
      "data-action": "delivery",
      transform: "transforms",
      "transform-job": "transforms",
      "transform-tag": "transforms",
      test: "transforms",
      "test-suite": "transforms",
      "transform-index": "transforms",
      "git-sync": "version-control",
      worktree: "version-control",
      workspace: "version-control",
      ci: "version-control",
      lint: "version-control",
      group: "admin",
      "api-key": "admin",
      setting: "admin",
      "content-translation": "admin",
      skills: "agent-helpers",
      schema: "agent-helpers",
      eid: "agent-helpers",
      uuid: "agent-helpers",
      "nano-id": "agent-helpers",
    };
    function expectedGroup(command: string): string | undefined {
      const name = topCommand(command);
      return Object.hasOwn(expected, name) ? expected[name] : undefined;
    }

    const topCommands = new Set(index.commands.map((entry) => topCommand(entry.command)));
    expect([...topCommands].toSorted()).toEqual(Object.keys(expected).toSorted());
    expect(
      index.commands
        .filter((entry) => entry.group !== expectedGroup(entry.command))
        .map((entry) => [entry.command, entry.group]),
    ).toEqual([]);
  });

  it("leaves the task group off a command group's own JSON index", async () => {
    const index = await helpIndex(["card", "--help", "--json"]);

    expect(index.commands.map((entry) => entry.command)).toContain("card list");
    expect(index.commands.filter((entry) => entry.group !== undefined)).toEqual([]);
  });
});
