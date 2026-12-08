import { afterEach, describe, expect, it } from "vitest";

import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";

interface CliOutcome {
  stdout: string;
  stderr: string;
  exitCode: number;
}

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
      stderr: "unknown command: transforms\n",
      exitCode: 2,
    });
  });

  it("names mb test for the removed transform-test command", async () => {
    expect(await runIsolated(["transform-test", "list"])).toEqual({
      stdout: "",
      stderr:
        "unknown command: transform-test (use mb test, such as mb test list --type transform)\n",
      exitCode: 2,
    });
  });
});
