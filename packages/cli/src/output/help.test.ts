import { defineCommand } from "citty";
import type { ArgsDef, CommandDef } from "citty";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";

import { connectionFlags, outputFlags, profileFlag } from "../commands/flags";
import { defineCommandGroup } from "../commands/group";
import { defineMetabaseCommand } from "../commands/runtime";
import main from "../main";
import { type MetabaseAugment, setMetabaseAugment } from "../runtime/command-augment";
import { CommandHelpIndex } from "../runtime/command-help";
import { resolveBreadcrumb, showUsage, showUsageJson, walkCommandPath } from "./help";

const ROOT_HELP_COLUMNS = 80;

describe("showUsage", () => {
  let chunks: string[];
  let originalColumns: number | undefined;
  let originalIsTty: boolean | undefined;

  beforeEach(() => {
    chunks = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk, encoding, callback) => {
      chunks.push(String(chunk));
      const done = typeof encoding === "function" ? encoding : callback;
      done?.(null);
      return true;
    });
    originalColumns = process.stdout.columns;
    originalIsTty = process.stdout.isTTY;
    setColumns(80);
    setIsTty(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setColumns(originalColumns);
    setIsTty(originalIsTty);
  });

  it("strips citty's '(<command name>)' breadcrumb suffix from the description line", async () => {
    const cmd = defineCommand({
      meta: { name: "demo", description: "Show authentication status for a profile" },
      args: { foo: { type: "string", description: "f" } },
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain("Show authentication status for a profile");
    expect(out).not.toMatch(/\(demo[^)]*\)/);
  });

  it("preserves the rest of the help body", async () => {
    const cmd = defineCommand({
      meta: { name: "demo", description: "demo cmd" },
      args: { foo: { type: "string", description: "the foo flag" } },
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain("USAGE");
    expect(out).toContain("--foo");
    expect(out).toContain("the foo flag");
  });

  it("appends an EXAMPLES section when defineMetabaseCommand declares examples", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "demo cmd" },
      requires: [],
      args: {},
      examples: ["mb demo --json", "mb demo --profile staging"],
      outputSchema: z.object({ ok: z.boolean() }),
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain("EXAMPLES");
    expect(out).toContain("mb demo --json");
    expect(out).toContain("mb demo --profile staging");
  });

  it("omits the EXAMPLES section when no examples are declared", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "demo cmd" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).not.toContain("EXAMPLES");
  });

  it("prints a command's details, and not its docs, in a DETAILS section between its description and its usage", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "Short summary" },
      requires: [],
      args: { limit: { type: "string", description: "Rows to return" } },
      details: "Longer per-command knowledge shown only on this page.",
      docs: "Prose for the reference page alone.",
      examples: ["mb demo"],
      skills: [{ skill: "core", purpose: "learn the conventions" }],
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toBe(
      [
        "Short summary",
        "",
        "DETAILS",
        "",
        "  Longer per-command knowledge shown only on this page.",
        "",
        "USAGE demo [OPTIONS]",
        "",
        "OPTIONS",
        "",
        "  --limit=<limit>    Rows to return",
        "       -h, --help    Show help for this command",
        "",
        "EXAMPLES",
        "",
        "  mb demo",
        "",
        "AGENT SKILLS",
        "",
        "  mb skills get core — learn the conventions",
        "",
        "Machine-readable help (flags): demo --help --json",
        "",
      ].join("\n"),
    );
  });

  it("wraps each paragraph of the details to a terminal's width, under its indent", async () => {
    setColumns(40);
    setIsTty(true);
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "Short summary" },
      requires: [],
      args: {},
      details: "Each paragraph wraps at a word boundary so that every line keeps its indent.",
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain(
      [
        "DETAILS",
        "",
        "  Each paragraph wraps at a word",
        "  boundary so that every line keeps its",
        "  indent.",
        "",
      ].join("\n"),
    );
  });

  it("keeps a code span on one line when it wraps the details", async () => {
    setColumns(40);
    setIsTty(true);
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "Short summary" },
      requires: [],
      args: {},
      details: "Print the query schema with (`mb schema query`), then send the body.",
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain(
      [
        "DETAILS",
        "",
        "  Print the query schema with",
        "  (`mb schema query`), then send the",
        "  body.",
        "",
      ].join("\n"),
    );
  });

  it("leaves each paragraph of the details whole when stdout is not a terminal", async () => {
    setColumns(40);
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "Short summary" },
      requires: [],
      args: {},
      details: "A reader that is a program takes each paragraph as one line, however long it is.",
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain(
      [
        "DETAILS",
        "",
        "  A reader that is a program takes each paragraph as one line, however long it is.",
        "",
      ].join("\n"),
    );
  });

  it("omits the DETAILS section when no details are declared", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "Short summary" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain("Short summary");
    expect(out).not.toContain("DETAILS");
  });

  it("strips citty's column-padding whitespace from short rows so a long description does not bloat every line", async () => {
    const cmd = defineCommand({
      meta: { name: "root", description: "root cmd" },
      subCommands: {
        short: defineCommand({
          meta: { name: "short", description: "Short description" },
          run() {
            return;
          },
        }),
        long: defineCommand({
          meta: {
            name: "long",
            description:
              "This is a much, much longer description that forces citty's formatLineColumns to pad every other row with trailing spaces up to this length.",
          },
          run() {
            return;
          },
        }),
      },
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    const shortRow = out.split("\n").find((line) => line.includes("Short description"));
    expect(shortRow).toBeDefined();
    expect(shortRow).toMatch(/Short description$/);
  });

  it("points a leaf with a body and an output at its help JSON and both schemas", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "bar", description: "demo bar" },
      requires: [],
      args: {},
      inputSchema: z.object({ name: z.string() }),
      outputSchema: z.object({ ok: z.boolean() }),
      run() {
        return;
      },
    });

    await showUsage(cmd, undefined, "mb foo bar");
    expect(trailingLines(chunks.join(""), 2)).toEqual([
      "Machine-readable help (flags): mb foo bar --help --json",
      "Body and output schemas: mb schema foo bar [--output]",
    ]);
  });

  it("labels a leaf without a body as flags only and points at its output schema", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "bar", description: "demo bar" },
      requires: [],
      args: {},
      outputSchema: z.object({ ok: z.boolean() }),
      run() {
        return;
      },
    });

    await showUsage(cmd, undefined, "mb foo bar");
    expect(trailingLines(chunks.join(""), 2)).toEqual([
      "Machine-readable help (flags): mb foo bar --help --json",
      "Output schema: mb schema foo bar --output",
    ]);
  });

  it("points a leaf with only a body at its body schema", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "bar", description: "demo bar" },
      requires: [],
      args: {},
      inputSchema: z.object({ name: z.string() }),
      run() {
        return;
      },
    });

    await showUsage(cmd, undefined, "mb foo bar");
    expect(trailingLines(chunks.join(""), 2)).toEqual([
      "Machine-readable help (flags): mb foo bar --help --json",
      "Body schema: mb schema foo bar",
    ]);
  });

  it("labels a leaf with a documents body as flags only and points at its body schema", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "bar", description: "demo bar" },
      requires: [],
      args: {},
      inputDocuments: {
        title: "Demo query",
        command: ["foo", "bar"],
        bundle: { schema: { type: "object" }, defs: {} },
      },
      run() {
        return;
      },
    });

    await showUsage(cmd, undefined, "mb foo bar");
    expect(trailingLines(chunks.join(""), 2)).toEqual([
      "Machine-readable help (flags): mb foo bar --help --json",
      "Body schema: mb schema foo bar",
    ]);
  });

  it("leaves the schema hint off a leaf that declares neither schema", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "bar", description: "demo bar" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });

    await showUsage(cmd, undefined, "mb foo bar");
    expect(trailingLines(chunks.join(""), 2)).toEqual([
      "",
      "Machine-readable help (flags): mb foo bar --help --json",
    ]);
  });

  it("appends a machine-readable index hint on a command-group page", async () => {
    const root = defineCommand({
      meta: { name: "mb", description: "root cmd" },
      subCommands: {
        auth: defineCommand({ meta: { name: "auth", description: "auth" }, run() {} }),
      },
      run() {
        return;
      },
    });

    await showUsage(root, undefined, "mb");
    const out = chunks.join("");
    expect(out).toContain("Machine-readable command index: mb --help --json");
  });

  it("separates the EXAMPLES footer from the body with a blank line", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "demo cmd" },
      requires: [],
      args: {},
      examples: ["mb demo --json"],
      outputSchema: z.object({ ok: z.boolean() }),
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain("\n\nEXAMPLES\n\n");
  });

  it("renders multi-character flag aliases as a single working --kebab form", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "list", description: "demo list" },
      requires: [],
      args: { ...outputFlags, ...profileFlag, ...connectionFlags },
      outputSchema: z.object({ ok: z.boolean() }),
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain("--max-bytes=<max_bytes>");
    expect(out).toContain("--api-key=<api_key>");
    expect(out).toContain("--skip-preflight");
    expect(out).not.toContain("--maxBytes");
    expect(out).not.toContain("--apiKey");
    expect(out).not.toContain("--skipPreflight");
    expect(out).not.toMatch(/(?<!-)-max-bytes/);
    expect(out).not.toMatch(/(?<!-)-skip-preflight/);
  });

  it("lists -h, --help in the OPTIONS block", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "list", description: "demo list" },
      requires: [],
      args: { ...outputFlags, ...profileFlag, ...connectionFlags },
      outputSchema: z.object({ ok: z.boolean() }),
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain("-h, --help");
    expect(out).toContain("Show help for this command");
  });

  it("prepends the full breadcrumb to a leaf USAGE line", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "bar", description: "demo bar" },
      requires: [],
      args: { ...outputFlags },
      outputSchema: z.object({ ok: z.boolean() }),
      run() {
        return;
      },
    });

    await showUsage(cmd, undefined, "mb foo bar");
    const out = chunks.join("");
    expect(out).toContain("USAGE mb foo bar [OPTIONS]");
  });

  it("collapses a command group's USAGE subcommand pipe-list to <command>", async () => {
    const cmd = defineCommand({
      meta: { name: "mb", description: "root cmd" },
      subCommands: {
        auth: defineCommand({ meta: { name: "auth", description: "auth" }, run() {} }),
        card: defineCommand({ meta: { name: "card", description: "card" }, run() {} }),
      },
      run() {
        return;
      },
    });

    await showUsage(cmd, undefined, "mb");
    const out = chunks.join("");
    expect(out).toContain("USAGE mb <command> [options]");
    expect(out).not.toContain("auth|card");
  });

  it("renders an AGENT SKILLS section from declared skill pointers, below the body", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "create", description: "demo create" },
      requires: [],
      args: {},
      skills: [
        { skill: "mbql", purpose: "author the dataset_query" },
        { skill: "visualization", purpose: "choose display and settings" },
      ],
      run() {
        return;
      },
    });

    await showUsage(cmd);
    const out = chunks.join("");
    expect(out).toContain("AGENT SKILLS");
    expect(out).toContain("mb skills get mbql — author the dataset_query");
    expect(out).toContain("mb skills get visualization — choose display and settings");
    expect(out.indexOf("AGENT SKILLS")).toBeGreaterThan(out.indexOf("USAGE"));
  });

  it("omits the AGENT SKILLS section when no skill pointers are declared", async () => {
    const cmd = defineMetabaseCommand({
      meta: { name: "demo", description: "demo cmd" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });

    await showUsage(cmd);
    expect(chunks.join("")).not.toContain("AGENT SKILLS");
  });

  it("adds the `mb skills list` pointer only on the root AGENT SKILLS section", async () => {
    const root = defineCommand({
      meta: { name: "mb", description: "root cmd" },
      subCommands: {
        auth: defineCommand({ meta: { name: "auth", description: "auth" }, run() {} }),
      },
      run() {
        return;
      },
    });
    setMetabaseAugment(root, {
      examples: [],
      details: null,
      docs: null,
      skills: [{ skill: "core", purpose: "auth and conventions" }],
      subCommandGroups: null,
      input: null,
      outputSchema: null,
      requires: null,
    });
    const leaf = defineMetabaseCommand({
      meta: { name: "list", description: "demo list" },
      requires: [],
      args: {},
      skills: [{ skill: "core", purpose: "auth and conventions" }],
      run() {
        return;
      },
    });

    await showUsage(root, undefined, "mb");
    const rootOut = chunks.join("");
    chunks = [];
    await showUsage(leaf);
    const leafOut = chunks.join("");

    expect(rootOut).toContain("mb skills list — every bundled skill");
    expect(leafOut).toContain("AGENT SKILLS");
    expect(leafOut).not.toContain("mb skills list — every bundled skill");
  });

  it("adds a getting-started hint on the root help and omits it elsewhere", async () => {
    const root = defineCommand({
      meta: { name: "mb", description: "root cmd" },
      subCommands: {
        auth: defineCommand({ meta: { name: "auth", description: "auth" }, run() {} }),
      },
      run() {
        return;
      },
    });
    const leaf = defineMetabaseCommand({
      meta: { name: "list", description: "demo list" },
      requires: [],
      args: {},
      outputSchema: z.object({ ok: z.boolean() }),
      run() {
        return;
      },
    });

    await showUsage(root, undefined, "mb");
    const rootOut = chunks.join("");
    chunks = [];
    await showUsage(leaf);
    const leafOut = chunks.join("");

    expect(rootOut).toContain("First time? Run `mb auth login` to connect to a Metabase instance.");
    expect(leafOut).not.toContain("First time?");
  });

  function groupedRoot(
    subCommandGroups: MetabaseAugment["subCommandGroups"],
    alphaDescription = "Alpha things",
  ): CommandDef {
    const root = defineCommand({
      meta: { name: "mb", description: "root cmd" },
      subCommands: {
        alpha: defineCommand({ meta: { name: "alpha", description: alphaDescription }, run() {} }),
        beta: defineCommand({
          meta: { name: "beta", alias: "b", description: "Beta things" },
          run() {},
        }),
        gamma: defineCommand({ meta: { name: "gamma", description: "Gamma things" }, run() {} }),
        secret: defineCommand({
          meta: { name: "secret", description: "Secret things", hidden: true },
          run() {},
        }),
      },
    });
    setMetabaseAugment(root, {
      examples: [],
      details: null,
      docs: null,
      skills: [],
      subCommandGroups,
      input: null,
      outputSchema: null,
      requires: null,
    });
    return root;
  }

  it("lists sections in task-group order and each section's rows in the map's key order", async () => {
    const root = groupedRoot({ gamma: "explore", alpha: "connect", beta: "explore" });

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "  Connect and set up",
      "    alpha    Alpha things",
      "",
      "  Explore and query",
      "    gamma    Gamma things",
      "  beta, b    Beta things",
      "",
    ]);
  });

  it("places an aliased row by its command's name", async () => {
    const root = groupedRoot({ beta: "connect", alpha: "explore", gamma: "explore" });

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "  Connect and set up",
      "  beta, b    Beta things",
      "",
      "  Explore and query",
      "    alpha    Alpha things",
      "    gamma    Gamma things",
      "",
    ]);
  });

  it("keeps a row the map does not name after the last group, under no heading", async () => {
    const root = groupedRoot({ gamma: "connect" });

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "  Connect and set up",
      "    gamma    Gamma things",
      "",
      "    alpha    Alpha things",
      "  beta, b    Beta things",
      "",
    ]);
  });

  it("leaves out the heading of a group none of whose commands is listed", async () => {
    const root = groupedRoot({
      secret: "connect",
      alpha: "explore",
      beta: "explore",
      gamma: "explore",
    });

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "  Explore and query",
      "    alpha    Alpha things",
      "  beta, b    Beta things",
      "    gamma    Gamma things",
      "",
    ]);
  });

  it("keeps a multi-line description with its row when rows are regrouped", async () => {
    const root = groupedRoot(
      { beta: "connect", alpha: "explore", gamma: "explore" },
      "Alpha line one\nbeta is line two",
    );

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "  Connect and set up",
      "  beta, b    Beta things",
      "",
      "  Explore and query",
      "    alpha    Alpha line one",
      "beta is line two",
      "    gamma    Gamma things",
      "",
    ]);
  });

  it("keeps a description line exactly as wide as the name column with its row", async () => {
    const root = groupedRoot(
      { beta: "connect", alpha: "explore", gamma: "explore" },
      "Alpha line one\nLine two.",
    );

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "  Connect and set up",
      "  beta, b    Beta things",
      "",
      "  Explore and query",
      "    alpha    Alpha line one",
      "Line two.",
      "    gamma    Gamma things",
      "",
    ]);
  });

  it("keeps a description line laid out like another command's row with its own row", async () => {
    const root = groupedRoot(
      { beta: "connect", alpha: "explore", gamma: "explore" },
      "Alpha line one\n     beta  is line two",
    );

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "  Connect and set up",
      "  beta, b    Beta things",
      "",
      "  Explore and query",
      "    alpha    Alpha line one",
      "     beta  is line two",
      "    gamma    Gamma things",
      "",
    ]);
  });

  it("groups every row under its heading when a description has a blank line", async () => {
    const root = groupedRoot(
      { alpha: "connect", gamma: "explore", beta: "explore" },
      "Alpha one\n\nAlpha three",
    );

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "  Connect and set up",
      "    alpha    Alpha one",
      "",
      "Alpha three",
      "",
      "  Explore and query",
      "    gamma    Gamma things",
      "  beta, b    Beta things",
      "",
    ]);
  });

  it("groups every row under its heading when a description ends in a newline", async () => {
    const root = groupedRoot(
      { alpha: "connect", gamma: "explore", beta: "explore" },
      "Alpha one\n",
    );

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "  Connect and set up",
      "    alpha    Alpha one",
      "",
      "",
      "  Explore and query",
      "    gamma    Gamma things",
      "  beta, b    Beta things",
      "",
    ]);
  });

  it("lists commands without headings when the subcommands are not grouped", async () => {
    const root = groupedRoot(null);

    await showUsage(root, undefined, "mb");
    expect(commandsSection(chunks.join(""))).toEqual([
      "COMMANDS",
      "",
      "    alpha    Alpha things",
      "  beta, b    Beta things",
      "    gamma    Gamma things",
      "",
    ]);
  });

  it("fits every line of the CLI's own COMMANDS block in 80 columns", async () => {
    await showUsage(main, undefined, "mb");
    const overWide = commandsSection(chunks.join("")).filter(
      (line) => line.length > ROOT_HELP_COLUMNS,
    );
    expect(overWide).toEqual([]);
  });
});

describe("showUsageJson", () => {
  let chunks: string[];

  beforeEach(() => {
    chunks = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk, encoding, callback) => {
      chunks.push(String(chunk));
      const done = typeof encoding === "function" ? encoding : callback;
      done?.(null);
      return true;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("emits the full entry for a leaf command", async () => {
    const leaf = defineMetabaseCommand({
      meta: { name: "bar", description: "demo bar" },
      requires: ["card.list"],
      args: {},
      outputSchema: z.object({ ok: z.boolean() }),
      examples: ["mb foo bar --json"],
      run() {
        return;
      },
    });

    await showUsageJson(leaf, "mb foo bar");
    const entry = parseJson(chunks.join(""), z.unknown(), { source: "help json" });

    expect(entry).toEqual({
      command: "foo bar",
      description: "demo bar",
      skills: [],
      examples: ["mb foo bar --json"],
      args: [],
      requires: { methods: ["card.list"], features: [] },
    });
  });

  it("emits the group's own description and skills alongside a full-path index", async () => {
    const bar = defineMetabaseCommand({
      meta: { name: "bar", description: "demo bar" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });
    const baz = defineMetabaseCommand({
      meta: { name: "baz", description: "demo baz" },
      requires: [],
      args: {},
      run() {
        return;
      },
    });
    const group = defineCommandGroup({
      name: "foo",
      description: "demo group",
      skills: [{ skill: "mbql", purpose: "author the dataset_query" }],
      subCommands: {
        bar: () => Promise.resolve(bar),
        baz: () => Promise.resolve(baz),
      },
    });

    await showUsageJson(group, "mb foo");
    const index = parseJson(chunks.join(""), CommandHelpIndex, { source: "help json" });

    expect(index).toEqual({
      description: "demo group",
      skills: [{ skill: "mbql", purpose: "author the dataset_query" }],
      commands: [
        { command: "foo bar", description: "demo bar" },
        { command: "foo baz", description: "demo baz" },
      ],
    });
  });
});

describe("resolveBreadcrumb", () => {
  function tree(): CommandDef {
    const leaf = defineCommand({
      meta: { name: "bar" },
      args: { id: { type: "positional", required: false } },
    });
    const group = defineCommand({
      meta: { name: "foo", alias: "f" },
      subCommands: { bar: leaf },
    });
    return defineCommand<ArgsDef>({
      meta: { name: "mb" },
      args: { profile: { type: "string" } },
      subCommands: { foo: group },
    });
  }

  it("walks subcommand tokens into a full breadcrumb", async () => {
    expect(await resolveBreadcrumb(tree(), ["foo", "bar", "123"])).toBe("mb foo bar");
  });

  it("resolves a command alias to its canonical name", async () => {
    expect(await resolveBreadcrumb(tree(), ["f", "bar"])).toBe("mb foo bar");
  });

  it("skips a value-taking flag and its argument before the subcommand", async () => {
    expect(await resolveBreadcrumb(tree(), ["--profile", "staging", "foo", "bar"])).toBe(
      "mb foo bar",
    );
  });

  it("stops at the first unknown token", async () => {
    expect(await resolveBreadcrumb(tree(), ["nope", "bar"])).toBe("mb");
  });
});

describe("walkCommandPath", () => {
  const leaf = defineCommand({
    meta: { name: "bar" },
    args: { id: { type: "positional", required: false } },
  });
  const group = defineCommand({
    meta: { name: "foo", alias: "f" },
    subCommands: { bar: leaf },
  });
  const root = defineCommand<ArgsDef>({
    meta: { name: "mb" },
    args: { profile: { type: "string" } },
    subCommands: { foo: group },
  });

  async function unknownOf(rawArgs: string[]): Promise<string | null> {
    return (await walkCommandPath(root, rawArgs, {})).unknownToken;
  }

  it("reaches a leaf through a valid subcommand path with a trailing positional", async () => {
    expect(await walkCommandPath(root, ["foo", "bar", "123"], {})).toEqual({
      segments: ["mb", "foo", "bar"],
      unknownToken: null,
      unknownIndex: null,
      command: leaf,
      parent: group,
      argsStart: 2,
    });
  });

  it("finds no unknown token when a command alias is used", async () => {
    expect(await unknownOf(["f", "bar"])).toBeNull();
  });

  it("finds no unknown token when only flags are present (a missing command, not an unknown one)", async () => {
    expect(await unknownOf(["--profile", "staging"])).toBeNull();
  });

  it("returns the unknown token at the root", async () => {
    expect(await unknownOf(["nope"])).toBe("nope");
  });

  it("returns the unknown token nested under a group", async () => {
    expect(await unknownOf(["foo", "frob"])).toBe("frob");
  });

  it("reads the value of a flag the group does not declare as a command", async () => {
    expect(await unknownOf(["foo", "--format", "json"])).toBe("json");
  });

  it("skips a shared flag and its value between commands", async () => {
    const shared: ArgsDef = { format: { type: "string" } };
    expect(await walkCommandPath(root, ["foo", "--format", "json", "bar"], shared)).toEqual({
      segments: ["mb", "foo", "bar"],
      unknownToken: null,
      unknownIndex: null,
      command: leaf,
      parent: group,
      argsStart: 4,
    });
  });
});

// The page ends in a newline, so its last lines are the ones before the empty tail.
function trailingLines(page: string, count: number): string[] {
  return page.split("\n").slice(-count - 1, -1);
}

function setColumns(columns: number | undefined): void {
  Object.defineProperty(process.stdout, "columns", { value: columns, configurable: true });
}

function setIsTty(isTty: boolean | undefined): void {
  Object.defineProperty(process.stdout, "isTTY", { value: isTty, configurable: true });
}

function commandsSection(page: string): string[] {
  const lines = page.split("\n");
  const start = lines.indexOf("COMMANDS");
  const end = lines.findIndex((line) => line.startsWith("Use mb <command> --help"));
  return lines.slice(start, end);
}
