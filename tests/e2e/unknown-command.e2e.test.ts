import { afterEach, describe, expect, it } from "vitest";

import { parseJson } from "@metabase/client/json";

import main from "../../packages/cli/src/main";
import {
  buildHelpIndex,
  CommandHelpIndex,
  resolveCommandPath,
} from "../../packages/cli/src/runtime/command-help";
import { cleanupConfigHome, mkTempConfigHome, runCli, type RunCliResult } from "./run-cli";

type CliOutcome = Omit<RunCliResult, "configHome">;

describe("unknown command e2e", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function runIsolated(args: readonly string[]): Promise<CliOutcome> {
    const configHome = await mkTempConfigHome();
    tempDirs.push(configHome);
    const { stdout, stderr, exitCode } = await runCli({ args, configHome });
    return { stdout, stderr, exitCode };
  }

  it("refuses an unknown command asked for help instead of printing the root help", async () => {
    expect(await runIsolated(["transforms", "--help"])).toEqual({
      stdout: "",
      stderr: "unknown command: transforms",
      exitCode: 2,
    });
  });

  it("reads a global flag's value as a value, not a command, when asked for help", async () => {
    const args = ["--profile", "x", "card", "--format", "json", "--help", "--json"];
    const { stdout, stderr, exitCode } = await runIsolated(args);

    expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
    const card = await resolveCommandPath(main, ["card"]);
    expect(parseJson(stdout, CommandHelpIndex, { source: "--help --json" })).toEqual(
      await buildHelpIndex(card, ["card"]),
    );
  });

  it("names mb test for the removed transform-test command", async () => {
    expect(await runIsolated(["transform-test", "list"])).toEqual({
      stdout: "",
      stderr:
        "unknown command: transform-test (use mb test, such as mb test list --type transform)",
      exitCode: 2,
    });
  });

  it("names no successor for a removed command name below the first command", async () => {
    expect(await runIsolated(["card", "transform-test"])).toEqual({
      stdout: "",
      stderr: "unknown command: transform-test",
      exitCode: 2,
    });
  });

  it("reports an unknown command as a JSON envelope under --json", async () => {
    expect(await runIsolated(["transforms", "--help", "--json"])).toEqual({
      stdout: "",
      stderr:
        '{"ok":false,"error":{"category":"config","message":"unknown command: transforms","exitCode":2}}',
      exitCode: 2,
    });
  });
});
