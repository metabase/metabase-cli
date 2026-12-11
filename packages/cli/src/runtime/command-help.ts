import type { ArgDef, ArgsDef, CommandDef, CommandMeta, SubCommandsDef } from "citty";
import { z } from "zod";

import {
  FEATURE_NAMES,
  featureAvailability,
  type FeatureName,
} from "@metabase/client/version/features";
import { METHOD_KEYS } from "@metabase/client/version/requirements";

import { resolveCitty, toAliasArray } from "./citty";
import { CodedConfigError } from "./coded-config-error";
import {
  type CommandRequirements,
  getMetabaseAugment,
  type MetabaseAugment,
} from "./command-augment";
import { TASK_GROUPS, type TaskGroupKey } from "./task-groups";

const CommandHelpArg = z.object({
  name: z.string(),
  type: z.enum(["string", "boolean", "positional", "enum"]),
  required: z.boolean(),
  description: z.string().optional(),
  default: z.union([z.string(), z.boolean(), z.number()]).optional(),
  alias: z.array(z.string()).optional(),
  options: z.array(z.string()).optional(),
});
export type CommandHelpArg = z.infer<typeof CommandHelpArg>;

const CommandHelpSkill = z.object({
  skill: z.string(),
  purpose: z.string(),
});
export type CommandHelpSkill = z.infer<typeof CommandHelpSkill>;

export const CLI_NAME = "mb";
export const OUTPUT_SCHEMA_FLAG = "--output";

export function skillCommand(skill: string): string {
  return `${CLI_NAME} skills get ${skill}`;
}

export function schemaCommand(command: string): string {
  return `${CLI_NAME} schema ${command}`;
}

// How help and the pages name a feature: the name, then the servers that hold it.
export function featureMention(feature: FeatureName): string {
  return `\`${feature}\` (${featureAvailability(feature)})`;
}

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

const TaskGroup = z.enum(TASK_GROUPS.map((group) => group.key));

const CommandIndexEntry = z.object({
  command: z.string(),
  description: z.string().nullable(),
  group: TaskGroup.optional(),
});
type CommandIndexEntry = z.infer<typeof CommandIndexEntry>;

export const CommandHelpIndex = z.object({
  description: z.string().nullable(),
  details: z.string().optional(),
  skills: z.array(CommandHelpSkill),
  commands: z.array(CommandIndexEntry),
});
export type CommandHelpIndex = z.infer<typeof CommandHelpIndex>;

const EMPTY_AUGMENT: MetabaseAugment = {
  examples: [],
  details: null,
  docs: null,
  skills: [],
  subCommandGroups: null,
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
  return {
    command: path.join(" "),
    description: readDescription(meta),
    ...detailsOf(augment),
    skills: Array.from(augment.skills),
    examples: Array.from(augment.examples),
    args: convertArgs(args),
    requires: augment.requires,
  };
}

export async function buildHelpIndex<T extends ArgsDef = ArgsDef>(
  cmd: CommandDef<T>,
  path: string[],
): Promise<CommandHelpIndex> {
  const meta = await resolveCitty(cmd.meta);
  const augment = getMetabaseAugment(cmd) ?? EMPTY_AUGMENT;
  return {
    description: readDescription(meta),
    ...detailsOf(augment),
    skills: Array.from(augment.skills),
    commands: await walk(cmd, path, null),
  };
}

interface HelpDetails {
  details?: string;
}

function detailsOf(augment: MetabaseAugment): HelpDetails {
  return augment.details === null ? {} : { details: augment.details };
}

export async function resolveCommandPath(
  root: CommandDef,
  segments: readonly string[],
): Promise<CommandDef> {
  let current: CommandDef = root;
  for (const [index, segment] of segments.entries()) {
    const subCommands = await resolveCitty(current.subCommands);
    const match = subCommands === undefined ? null : await findSubCommand(subCommands, segment);
    if (match === null) {
      throw new CodedConfigError(
        "usage.unknown-command",
        `unknown command: ${segments.slice(0, index + 1).join(" ")}`,
      );
    }
    current = match.command;
  }
  return current;
}

interface SubCommandMatch {
  name: string;
  command: CommandDef;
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
    return { name: meta?.name ?? token, command };
  }
  for (const [key, loader] of Object.entries(subCommands)) {
    const command = await resolveCitty(loader);
    if (command === undefined) {
      continue;
    }
    const meta = await resolveCitty(command.meta);
    if (toAliasArray(meta?.alias).includes(token)) {
      return { name: meta?.name ?? key, command };
    }
  }
  return null;
}

// `group` is the task group from the nearest ancestor whose `subCommandGroups` names the branch
// this command sits in, or `null` when none does.
async function walk<T extends ArgsDef>(
  cmd: CommandDef<T>,
  path: string[],
  group: TaskGroupKey | null,
): Promise<CommandIndexEntry[]> {
  const meta = await resolveCitty(cmd.meta);
  if (meta?.hidden === true) {
    return [];
  }

  const subCommands = await resolveCitty(cmd.subCommands);
  if (subCommands && Object.keys(subCommands).length > 0) {
    const subCommandGroups = getMetabaseAugment(cmd)?.subCommandGroups ?? null;
    const nested = await Promise.all(
      Object.entries(subCommands).map(async ([name, lazy]) => {
        const sub = await resolveCitty(lazy);
        const subGroup = declaredGroup(subCommandGroups, name) ?? group;
        return sub ? walk(sub, [...path, name], subGroup) : [];
      }),
    );
    return nested.flat();
  }

  return [{ command: path.join(" "), description: readDescription(meta), ...groupOf(group) }];
}

interface IndexGroup {
  group?: TaskGroupKey;
}

function groupOf(group: TaskGroupKey | null): IndexGroup {
  return group === null ? {} : { group };
}

function declaredGroup(
  groups: MetabaseAugment["subCommandGroups"],
  name: string,
): TaskGroupKey | null {
  if (groups === null || !Object.hasOwn(groups, name)) {
    return null;
  }
  return groups[name] ?? null;
}

// citty leaves `description` optional, so a node can legitimately have nothing to say. Absence is
// `null`: an empty sentence reads as one the command declared, and a reader cannot tell the two
// apart.
function readDescription(meta: CommandMeta | undefined): string | null {
  return typeof meta?.description === "string" ? meta.description : null;
}

export function convertArgs(args: ArgsDef): CommandHelpArg[] {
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
