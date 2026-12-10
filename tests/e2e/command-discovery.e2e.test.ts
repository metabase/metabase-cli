import { afterEach, assert, describe, expect, it } from "vitest";

import main from "../../packages/cli/src/main";
import { resolveCitty } from "../../packages/cli/src/runtime/citty";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";

// A command row's first name, before any `, <alias>` and the description.
const ROW_NAME = /^\s*([^,\s]+)/;

// A group's heading is the line after each blank line in the section.
function isHeading(line: string, index: number, section: readonly string[]): boolean {
  return line !== "" && section[index - 1] === "";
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

  async function rootCommandsSection(): Promise<string[]> {
    const result = await runCli({ args: ["--help"], configHome: await makeIsolatedConfigHome() });
    expect(result.exitCode, result.stderr).toBe(0);
    const lines = result.stdout.split("\n");
    const start = lines.indexOf("COMMANDS");
    const end = lines.findIndex((line) => line.startsWith("Use mb <command> --help"));
    return lines.slice(start, end);
  }

  it("lists the root's commands under group headings in declared order", async () => {
    const section = await rootCommandsSection();

    expect(section.filter(isHeading)).toEqual([
      "  Getting started",
      "  Content",
      "  Data apps",
      "  Data model",
      "  Transforms",
      "  Sync and CI",
      "  Admin",
      "  Utilities",
    ]);
  });

  it("lists every registered command as a row of the grouped root help", async () => {
    const section = await rootCommandsSection();
    const subCommands = await resolveCitty(main.subCommands);
    assert(subCommands !== undefined, "expected the root to have subcommands");

    const rows = section.filter(
      (line, index) => line !== "" && line !== "COMMANDS" && !isHeading(line, index, section),
    );
    const names = rows.flatMap((row) => {
      const name = ROW_NAME.exec(row)?.[1];
      return name === undefined ? [] : [name];
    });
    expect(names.toSorted()).toEqual(Object.keys(subCommands).toSorted());
  });
});
