import { afterEach, describe, expect, it } from "vitest";

import { parseJson } from "@metabase/client/json";

import main from "../../packages/cli/src/main";
import type { ErrorCode } from "../../packages/cli/src/runtime/coded-config-error";
import {
  buildHelpIndex,
  CommandHelpIndex,
  resolveCommandPath,
} from "../../packages/cli/src/runtime/command-help";
import { configErrorEnvelope } from "./cli-error";
import { cleanupConfigHome, mkTempConfigHome, runCli, type RunCliResult } from "./run-cli";

type CliOutcome = Omit<RunCliResult, "configHome">;
const ROOT_COMMANDS =
  "Available: auth, db, table, field, upload, content-translation, card, dashboard, subscription, data-action, data-app, api-key, alert, collection, library, document, glossary, group, transform, transform-index, transform-job, transform-tag, test, test-suite, ci, lint, setting, search, git-sync, workspace, worktree, setup, snippet, segment, measure, dependency, timeline, timeline-event, eid, query, schema, uuid, nano-id, upgrade, skills";
const CARD_COMMANDS = "Available: list, get, query, alerts, create, update, verify, archive";
const UNKNOWN_TRANSFORMS = `unknown command: transforms\nDid you mean: mb transform?\n${ROOT_COMMANDS}`;
const TRANSFORM_TEST_REMOVED = `unknown command: transform-test (use mb test, such as mb test list --type transform)\n${ROOT_COMMANDS}`;
const CARD_FROB = `unknown command: card frob\n${CARD_COMMANDS}`;

function jsonEnvelope(code: ErrorCode, message: string): string {
  return JSON.stringify(configErrorEnvelope(code, message));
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
      stderr: UNKNOWN_TRANSFORMS,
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
      stderr: TRANSFORM_TEST_REMOVED,
      exitCode: 2,
    });
  });

  it("names no successor for a removed command name below the first command", async () => {
    expect(await runIsolated(["card", "transform-test"])).toEqual({
      stdout: "",
      stderr: `unknown command: card transform-test\n${CARD_COMMANDS}`,
      exitCode: 2,
    });
  });

  it("reports an unknown command as a JSON envelope under --json", async () => {
    expect(await runIsolated(["transforms", "--help", "--json"])).toEqual({
      stdout: "",
      stderr: jsonEnvelope("usage.unknown-command", UNKNOWN_TRANSFORMS),
      exitCode: 2,
    });
  });

  it("names mb test for transform-test asked for help after --json", async () => {
    expect(await runIsolated(["--json", "transform-test", "--help"])).toEqual({
      stdout: "",
      stderr: jsonEnvelope("usage.unknown-command", TRANSFORM_TEST_REMOVED),
      exitCode: 2,
    });
  });

  it("prints help when a command's own flag and its value precede the verb", async () => {
    const { stdout, stderr, exitCode } = await runIsolated([
      "test",
      "--id",
      "transform-test:1",
      "get",
      "--help",
    ]);

    expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
    expect(stdout).toContain("USAGE mb test <command>");
  });

  it("prints help without echoing the value of a misspelled flag", async () => {
    const plain = await runIsolated(["card", "--help"]);

    expect(plain.exitCode).toBe(0);
    expect(await runIsolated(["card", "--apikey", "SECRET", "--help"])).toEqual(plain);
  });

  it("prints help without echoing the token after a global flag given an empty value", async () => {
    const plain = await runIsolated(["card", "--help"]);

    expect(plain.exitCode).toBe(0);
    expect(await runIsolated(["card", "--api-key=", "SECRET", "--help"])).toEqual(plain);
  });

  it("describes the group, not a verb named like a global flag's value, when asked for help", async () => {
    const { stdout, stderr, exitCode } = await runIsolated([
      "card",
      "--format",
      "list",
      "--help",
      "--json",
    ]);

    expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
    const card = await resolveCommandPath(main, ["card"]);
    expect(parseJson(stdout, CommandHelpIndex, { source: "--help --json" })).toEqual(
      await buildHelpIndex(card, ["card"]),
    );
  });

  it("prints the group help when a global flag's value is an Object prototype key", async () => {
    const { stdout, stderr, exitCode } = await runIsolated([
      "card",
      "--format",
      "hasOwnProperty",
      "--help",
    ]);

    expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
    expect(stdout).toContain("USAGE mb card <command>");
  });

  it("reads -h as a help flag, so a global flag's value stays a value", async () => {
    const { stdout, stderr, exitCode } = await runIsolated([
      "card",
      "--format",
      "json",
      "-h",
      "--json",
    ]);

    expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
    const card = await resolveCommandPath(main, ["card"]);
    expect(parseJson(stdout, CommandHelpIndex, { source: "-h --json" })).toEqual(
      await buildHelpIndex(card, ["card"]),
    );
  });

  it("reports an unknown command as a JSON envelope under --json without --help", async () => {
    expect(await runIsolated(["transforms", "--json"])).toEqual({
      stdout: "",
      stderr: jsonEnvelope("usage.unknown-command", UNKNOWN_TRANSFORMS),
      exitCode: 2,
    });
  });

  it("reports an unknown command as a JSON envelope under --format json without --help", async () => {
    expect(await runIsolated(["transforms", "--format", "json"])).toEqual({
      stdout: "",
      stderr: jsonEnvelope("usage.unknown-command", UNKNOWN_TRANSFORMS),
      exitCode: 2,
    });
  });

  it("reports an unknown command as a JSON envelope under --format=json without --help", async () => {
    expect(await runIsolated(["transforms", "--format=json"])).toEqual({
      stdout: "",
      stderr: jsonEnvelope("usage.unknown-command", UNKNOWN_TRANSFORMS),
      exitCode: 2,
    });
  });

  it("reads a --json after -- as an argument, not an output flag", async () => {
    expect(await runIsolated(["transforms", "--", "--json"])).toEqual({
      stdout: "",
      stderr: UNKNOWN_TRANSFORMS,
      exitCode: 2,
    });
  });

  it("names mb test for transform-test when --help precedes it", async () => {
    expect(await runIsolated(["--help", "transform-test"])).toEqual({
      stdout: "",
      stderr: TRANSFORM_TEST_REMOVED,
      exitCode: 2,
    });
  });

  it("suggests get for show and lists the card commands, as plain text on a pipe", async () => {
    expect(await runIsolated(["card", "show"])).toEqual({
      stdout: "",
      stderr: `unknown command: card show\nDid you mean: mb card get?\n${CARD_COMMANDS}`,
      exitCode: 2,
    });
  });

  it("names a global flag inside the command, not its value", async () => {
    expect(await runIsolated(["card", "--profile", "test", "list"])).toEqual({
      stdout: "",
      stderr: "--profile goes before or after the command, never inside it",
      exitCode: 2,
    });
  });

  it("reports an unknown command as plain text under --format text", async () => {
    expect(await runIsolated(["card", "frob", "--format", "text"])).toEqual({
      stdout: "",
      stderr: CARD_FROB,
      exitCode: 2,
    });
  });

  it("reports an unknown command as plain text beside a flag named _, which citty cannot parse", async () => {
    expect(await runIsolated(["card", "frob", "--_"])).toEqual({
      stdout: "",
      stderr: CARD_FROB,
      exitCode: 2,
    });
  });

  it("suggests the flag a typo is near, in the command's output format", async () => {
    expect(await runIsolated(["card", "list", "--limt", "5"])).toEqual({
      stdout: "",
      stderr: jsonEnvelope("usage.unknown-flag", "unknown flag: --limt\nDid you mean: --limit?"),
      exitCode: 2,
    });
  });
});
