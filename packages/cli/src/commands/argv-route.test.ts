import { describe, expect, it } from "vitest";

import main from "../main";
import { resolveCommandPath } from "../runtime/command-help";
import { CodedConfigError } from "../runtime/coded-config-error";
import { asksForJson, routeArgv } from "./argv-route";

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
      error: new CodedConfigError("usage.unknown-command", "unknown command: transforms"),
    });
  });

  it.each([
    ["--json", ["--json", "transforms", "--help"], "transforms"],
    ["--no-json", ["--no-json", "transforms", "--help"], "transforms"],
    ["--format=json", ["--format=json", "transforms", "--help"], "transforms"],
    ["--profile=prod", ["--profile=prod", "transforms", "--help"], "transforms"],
    ["-pprod", ["-pprod", "transforms", "--help"], "transforms"],
    ["--json below a group", ["card", "--json", "frob", "--help"], "frob"],
  ])("refuses an unknown command after %s", async (_flag, argv, unknown) => {
    expect(await routeArgv(main, argv)).toStrictEqual({
      kind: "unknown-command",
      error: new CodedConfigError("usage.unknown-command", `unknown command: ${unknown}`),
    });
  });

  it("names mb test for transform-test after a global flag that takes no value", async () => {
    expect(await routeArgv(main, ["--json", "transform-test", "--help"])).toStrictEqual({
      kind: "unknown-command",
      error: new CodedConfigError(
        "usage.unknown-command",
        "unknown command: transform-test (use mb test, such as mb test list --type transform)",
      ),
    });
  });

  it("names mb test for transform-test when --help precedes it", async () => {
    expect(await routeArgv(main, ["--help", "transform-test"])).toStrictEqual({
      kind: "unknown-command",
      error: new CodedConfigError(
        "usage.unknown-command",
        "unknown command: transform-test (use mb test, such as mb test list --type transform)",
      ),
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
      error: new CodedConfigError("usage.unknown-command", "unknown command: transform-test"),
    });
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
  ])("asks for text under %s", (_flag, rawArgs) => {
    expect(asksForJson(rawArgs)).toBe(false);
  });
});
