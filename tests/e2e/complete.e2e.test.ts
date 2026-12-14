import { afterEach, describe, expect, it } from "vitest";

import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { cleanupConfigHome, mkTempConfigHome, runCli, type RunCliResult } from "./run-cli";
import { seedProfile } from "./seed-profile";

type CompletionRun = Omit<RunCliResult, "configHome">;

interface ScriptCase {
  shell: string;
  // The line through which the script asks the CLI for candidates on every Tab.
  invocation: string;
}

const SCRIPT_CASES: readonly ScriptCase[] = [
  { shell: "bash", invocation: 'requestComp="mb complete -- ${words[@]:1}"' },
  { shell: "zsh", invocation: 'requestComp="mb complete -- ${quoted_args[*]}"' },
  {
    shell: "fish",
    invocation: 'set -l results (mb complete -- $args[2..-1] "$lastArg" 2> /dev/null)',
  },
  { shell: "powershell", invocation: "$RequestComp = \"& mb complete '--' $QuotedArgs\"" },
];

describe("complete e2e", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function makeIsolatedConfigHome(): Promise<string> {
    const dir = await mkTempConfigHome();
    tempDirs.push(dir);
    return dir;
  }

  async function complete(configHome: string, words: readonly string[]): Promise<CompletionRun> {
    const result = await runCli({ args: ["complete", "--", ...words], configHome });
    return { exitCode: result.exitCode, stderr: result.stderr, stdout: result.stdout };
  }

  it("offers the commands a prefix can still name, with their descriptions", async () => {
    expect(await complete(await makeIsolatedConfigHome(), ["da"])).toEqual({
      exitCode: 0,
      stderr: "",
      stdout: [
        "dashboard\tManage Metabase dashboards",
        "data-action\tManage Metabase data actions",
        "data-app\tManage Metabase data apps",
        ":4",
      ].join("\n"),
    });
  });

  it("offers the allowed values of --format", async () => {
    expect(
      await complete(await makeIsolatedConfigHome(), ["card", "list", "--format", ""]),
    ).toEqual({
      exitCode: 0,
      stderr: "",
      stdout: "auto\t\njson\t\ntext\t\n:4",
    });
  });

  it("offers the saved profile names after --profile", async () => {
    const configHome = await makeIsolatedConfigHome();
    await seedProfile(configHome, "prod");
    await seedProfile(configHome, "staging");

    expect(await complete(configHome, ["card", "list", "--profile", ""])).toEqual({
      exitCode: 0,
      stderr: "",
      stdout: "prod\t\nstaging\t\n:4",
    });
  });

  it("answers the default directive alone on a --file value, leaving the word to the shell", async () => {
    expect(
      await complete(await makeIsolatedConfigHome(), ["card", "create", "--file", ""]),
    ).toEqual({
      exitCode: 0,
      stderr: "",
      stdout: ":0",
    });
  });

  it("completes past a typed -h rather than printing help", async () => {
    expect(await complete(await makeIsolatedConfigHome(), ["card", "-h", ""])).toEqual({
      exitCode: 0,
      stderr: "",
      stdout: [
        "list\tList cards (questions, models, metrics)",
        "get\tGet a card by id",
        "query\tRun a saved card and return results (json envelope, or stream CSV/JSON/XLSX via --export-format)",
        "alerts\tList alerts watching a card",
        "create\tCreate a card (question, model, or metric) from JSON",
        "update\tUpdate a card by id (partial)",
        "verify\tMark a card verified, or withdraw the mark with --remove",
        "archive\tArchive (soft-delete) a card by id",
        ":4",
      ].join("\n"),
    });
  });

  it.each(SCRIPT_CASES)(
    "prints a $shell script that runs `mb complete --` on every Tab",
    async ({ shell, invocation }) => {
      const result = await runCli({
        args: ["complete", shell],
        configHome: await makeIsolatedConfigHome(),
      });

      expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(result.stdout).toContain(invocation);
    },
  );

  it("refuses a shell it has no script for with a ConfigError (exit 2)", async () => {
    const result = await runCli({
      args: ["complete", "pwsh"],
      configHome: await makeIsolatedConfigHome(),
    });

    expect({
      exitCode: result.exitCode,
      category: cliErrorCategory(result.stderr),
      message: cliErrorMessage(result.stderr),
      stdout: result.stdout,
    }).toEqual({
      exitCode: 2,
      category: "config",
      message: 'invalid shell: "pwsh" (expected one of: bash, zsh, fish, powershell)',
      stdout: "",
    });
  });

  it("refuses a missing shell with a ConfigError (exit 2) naming the argument", async () => {
    const result = await runCli({
      args: ["complete"],
      configHome: await makeIsolatedConfigHome(),
    });

    expect({
      exitCode: result.exitCode,
      category: cliErrorCategory(result.stderr),
      message: cliErrorMessage(result.stderr),
      stdout: result.stdout,
    }).toEqual({
      exitCode: 2,
      category: "config",
      message: "missing argument: <shell> (this command takes <shell>)",
      stdout: "",
    });
  });
});
