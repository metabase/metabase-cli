import type { ArgDef, ArgsDef, CommandDef, CommandMeta, SubCommandsDef } from "citty";
import { z } from "zod";

import { ConfigError } from "@metabase/client/errors";
import { FEATURE_NAMES } from "@metabase/client/version/features";
import { METHOD_KEYS } from "@metabase/client/version/requirements";

import { resolveCitty, toAliasArray } from "./citty";
import {
  type CommandRequirements,
  getDeprecatedAlias,
  getMetabaseAugment,
  type MetabaseAugment,
} from "./command-augment";

const CommandHelpArg = z.object({
  name: z.string(),
  type: z.enum(["string", "boolean", "positional", "enum"]),
  required: z.boolean(),
  description: z.string().optional(),
  default: z.union([z.string(), z.boolean(), z.number()]).optional(),
  alias: z.array(z.string()).optional(),
  options: z.array(z.string()).optional(),
});
type CommandHelpArg = z.infer<typeof CommandHelpArg>;

const CommandHelpSkill = z.object({
  skill: z.string(),
  purpose: z.string(),
});
type CommandHelpSkill = z.infer<typeof CommandHelpSkill>;

export const CLI_NAME = "mb";

const CommandHelpRequires: z.ZodType<CommandRequirements> = z.object({
  methods: z.array(z.enum(METHOD_KEYS)),
  features: z.array(z.enum(FEATURE_NAMES)),
});

export const CommandHelpEntry = z.object({
  command: z.string(),
  description: z.string().nullable(),
  details: z.string().optional(),
  skills: z.array(CommandHelpSkill),
  examples: z.array(z.string()),
  args: z.array(CommandHelpArg),
  requires: CommandHelpRequires.nullable(),
});
export type CommandHelpEntry = z.infer<typeof CommandHelpEntry>;

const CommandIndexEntry = z.object({
  command: z.string(),
  description: z.string().nullable(),
});
type CommandIndexEntry = z.infer<typeof CommandIndexEntry>;

export const CommandHelpIndex = z.object({
  description: z.string().nullable(),
  skills: z.array(CommandHelpSkill),
  commands: z.array(CommandIndexEntry),
});
export type CommandHelpIndex = z.infer<typeof CommandHelpIndex>;

const EMPTY_AUGMENT: MetabaseAugment = {
  examples: [],
  details: null,
  skills: [],
  input: null,
  outputSchema: null,
  requires: null,
};

export async function buildHelpEntry<T extends ArgsDef = ArgsDef>(
  cmd: CommandDef<T>,
  path: string[],
): Promise<CommandHelpEntry> {
  const meta = await resolveCitty(cmd.meta);
  const args = (await resolveCitty(cmd.args)) ?? {};
  const augment = getMetabaseAugment(cmd) ?? EMPTY_AUGMENT;
  const entry: CommandHelpEntry = {
    command: path.join(" "),
    description: readDescription(meta),
    skills: Array.from(augment.skills),
    examples: Array.from(augment.examples),
    args: convertArgs(args),
    requires: augment.requires,
  };
  if (augment.details !== null) {
    entry.details = augment.details;
  }
  return entry;
}

export async function buildHelpIndex<T extends ArgsDef = ArgsDef>(
  cmd: CommandDef<T>,
  path: string[],
): Promise<CommandHelpIndex> {
  const meta = await resolveCitty(cmd.meta);
  const augment = getMetabaseAugment(cmd) ?? EMPTY_AUGMENT;
  return {
    description: readDescription(meta),
    skills: Array.from(augment.skills),
    commands: await walk(cmd, path),
  };
}

interface ResolvedCommandPath {
  command: CommandDef;
  name: string;
  deprecatedAliases: DeprecatedAliasUse[];
}

export async function resolveCommandPath(
  root: CommandDef,
  segments: readonly string[],
): Promise<ResolvedCommandPath> {
  const names: string[] = [];
  const deprecatedAliases: DeprecatedAliasUse[] = [];
  let current: CommandDef = root;
  for (const [index, segment] of segments.entries()) {
    const subCommands = await resolveCitty(current.subCommands);
    const match = subCommands === undefined ? null : await findSubCommand(subCommands, segment);
    if (match === null) {
      throw new ConfigError(`unknown command: ${segments.slice(0, index + 1).join(" ")}`);
    }
    const use = deprecatedAliasUse([CLI_NAME, ...names], segment, match);
    if (use !== null) {
      deprecatedAliases.push(use);
    }
    names.push(match.name);
    current = match.command;
  }
  return { command: current, name: names.join(" "), deprecatedAliases };
}

interface SubCommandMatch {
  key: string;
  name: string;
  command: CommandDef;
  deprecated: boolean;
}

export async function findSubCommand(
  subCommands: SubCommandsDef,
  token: string,
): Promise<SubCommandMatch | null> {
  const direct = Object.hasOwn(subCommands, token) ? subCommands[token] : undefined;
  if (direct !== undefined) {
    const command = await resolveCitty(direct);
    if (command === undefined) {
      return null;
    }
    const meta = await resolveCitty(command.meta);
    return { key: token, name: meta?.name ?? token, command, deprecated: false };
  }
  for (const [key, loader] of Object.entries(subCommands)) {
    const command = await resolveCitty(loader);
    if (command === undefined) {
      continue;
    }
    const meta = await resolveCitty(command.meta);
    // A deprecated alias stays out of citty's `meta.alias`, which help prints beside the name.
    const deprecated = getDeprecatedAlias(command) === token;
    if (deprecated || toAliasArray(meta?.alias).includes(token)) {
      return { key, name: meta?.name ?? key, command, deprecated };
    }
  }
  return null;
}

export interface DeprecatedAliasUse {
  typed: string;
  current: string;
}

export function deprecatedAliasUse(
  parents: readonly string[],
  token: string,
  match: SubCommandMatch,
): DeprecatedAliasUse | null {
  if (!match.deprecated) {
    return null;
  }
  return { typed: [...parents, token].join(" "), current: [...parents, match.name].join(" ") };
}

async function walk<T extends ArgsDef>(
  cmd: CommandDef<T>,
  path: string[],
): Promise<CommandIndexEntry[]> {
  const meta = await resolveCitty(cmd.meta);
  if (meta?.hidden === true) {
    return [];
  }

  const subCommands = await resolveCitty(cmd.subCommands);
  if (subCommands && Object.keys(subCommands).length > 0) {
    const groups = await Promise.all(
      Object.entries(subCommands).map(async ([name, lazy]) => {
        const sub = await resolveCitty(lazy);
        return sub ? walk(sub, [...path, name]) : [];
      }),
    );
    return groups.flat();
  }

  return [{ command: path.join(" "), description: readDescription(meta) }];
}

// citty leaves `description` optional, so a node can legitimately have nothing to say. Absence is
// `null`: an empty sentence reads as one the command declared, and a reader cannot tell the two
// apart.
function readDescription(meta: CommandMeta | undefined): string | null {
  return typeof meta?.description === "string" ? meta.description : null;
}

function convertArgs(args: ArgsDef): CommandHelpArg[] {
  return Object.entries(args).map(([name, def]) => convertArg(name, def));
}

function convertArg(name: string, def: ArgDef): CommandHelpArg {
  const arg: CommandHelpArg = {
    name,
    type: def.type ?? "string",
    required: def.required === true && def.default === undefined,
  };
  if (def.description) {
    arg.description = def.description;
  }
  if (isPrimitiveDefault(def.default)) {
    arg.default = def.default;
  }
  const alias = readAlias(def);
  if (alias.length > 0) {
    arg.alias = alias;
  }
  const options = readOptions(def);
  if (options.length > 0) {
    arg.options = options;
  }
  return arg;
}

function readOptions(def: ArgDef): string[] {
  if (!("options" in def) || !Array.isArray(def.options)) {
    return [];
  }
  return [...def.options];
}

function readAlias(def: ArgDef): string[] {
  return "alias" in def ? toAliasArray(def.alias) : [];
}

function isPrimitiveDefault(value: unknown): value is string | boolean | number {
  return typeof value === "string" || typeof value === "boolean" || typeof value === "number";
}
