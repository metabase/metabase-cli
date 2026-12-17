#!/usr/bin/env node
import { parseArgs, runCommand, runMain } from "citty";
import type { ArgsDef, CommandDef } from "citty";

import { assertRequiredArguments } from "./commands/argv";
import { asksForJson, routeArgv } from "./commands/argv-route";
import { normalizeArgv } from "./commands/command-line";
import { resolveOutputFormat } from "./commands/context";
import type { Format } from "./output/types";
import { trustSystemCa } from "./core/system-ca";
import main from "./main";
import { reportError } from "./output/error";
import { resolveBreadcrumb, resolveLeafArgv, showUsage, showUsageJson } from "./output/help";
import { ARGUMENT_SEPARATOR } from "./runtime/citty";
import { installInterruptHandler } from "./runtime/interrupt";

const OUTPUT_FORMAT_FLAGS = ["json", "format"] as const;
const COMPLETE_COMMAND = "complete";

async function run(): Promise<void> {
  installInterruptHandler((code) => process.exit(code));
  const argv = process.argv.slice(2);
  if (isCompletionRequest(argv)) {
    await runCommand(main, { rawArgs: argv });
    return;
  }
  trustSystemCa();
  const rawArgs = await normalizeArgv(main, argv);
  const wantsJson = asksForJson(rawArgs);

  const showHelp = async <T extends ArgsDef = ArgsDef>(
    cmd: CommandDef<T>,
    parent: CommandDef<T> | undefined,
    breadcrumb: string,
  ): Promise<void> => {
    if (wantsJson) {
      await showUsageJson(cmd, breadcrumb);
      return;
    }
    await showUsage(cmd, parent, breadcrumb);
  };
  const showUsageWithBreadcrumb = async <T extends ArgsDef = ArgsDef>(
    cmd: CommandDef<T>,
    parent?: CommandDef<T>,
  ): Promise<void> => showHelp(cmd, parent, await resolveBreadcrumb(main, rawArgs));

  if (rawArgs.length === 0) {
    await showUsageWithBreadcrumb(main);
    return;
  }
  const route = await routeArgv(main, argv);
  if (route.kind === "unknown-command") {
    reportError(route.error, wantsJson ? "json" : undefined);
    return;
  }
  if (route.kind === "group") {
    // Help on stdout would read as a success to a caller that asked for JSON and named no command.
    if (wantsJson) {
      reportError(route.error, "json");
      return;
    }
    // citty would read the value of a flag after the group, such as `--api-key <key>`, as one of
    // its commands and echo it, so it is handed the group alone.
    await runMain(main, { showUsage: showUsageWithBreadcrumb, rawArgs: route.commandPath });
    return;
  }
  if (route.kind === "help") {
    await showHelp(route.command, route.parent, route.breadcrumb);
    return;
  }
  if (await refusedLeafArgv(rawArgs)) {
    return;
  }
  await runMain(main, { showUsage: showUsageWithBreadcrumb, rawArgs });
}

// A completion script asks for candidates on every Tab as `complete -- <words>`. The request goes
// to the completer past runMain, which would answer a typed `-h` anywhere in the words with help. A
// completion opens no connection, so it skips reading the system CA store, which every Tab would
// otherwise wait on.
function isCompletionRequest(argv: readonly string[]): boolean {
  return argv[0] === COMPLETE_COMMAND && argv[1] === ARGUMENT_SEPARATOR;
}

async function refusedLeafArgv(rawArgs: readonly string[]): Promise<boolean> {
  const leaf = await resolveLeafArgv(main, rawArgs);
  if (leaf === null) {
    return false;
  }
  const leafArgs = rawArgs.slice(leaf.argsStart);
  try {
    assertRequiredArguments(leafArgs, leaf.argsDef);
    return false;
  } catch (error) {
    reportError(error, reportFormat(leafArgs, leaf.argsDef));
    return true;
  }
}

// Parsed against the output flags alone: citty's parse of the whole definition throws on the very
// positional that is missing. A `--format` value the command would itself refuse leaves the argv
// error in plain text, as does a flag named `_`, on whose key citty keeps the positionals and so
// throws.
function reportFormat(leafArgs: readonly string[], argsDef: ArgsDef): Format | undefined {
  const outputFlags = Object.fromEntries(
    OUTPUT_FORMAT_FLAGS.flatMap((key) => {
      const def = argsDef[key];
      return def === undefined ? [] : [[key, def]];
    }),
  );
  try {
    const parsed = parseArgs([...leafArgs], outputFlags);
    const format = parsed["format"];
    const json = parsed["json"] === true;
    return resolveOutputFormat(typeof format === "string" ? { json, format } : { json });
  } catch {
    return undefined;
  }
}

void run().catch((error: unknown) => {
  reportError(error);
});
