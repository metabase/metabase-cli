import type { ZodType } from "zod";

import type { FeatureName } from "@metabase/client/version/features";
import type { MethodKey } from "@metabase/client/version/requirements";

import type { TaskGroupKey } from "./task-groups";

export interface SkillPointer {
  skill: string;
  purpose: string;
}

export interface CommandRequirements {
  methods: readonly MethodKey[];
  features: readonly FeatureName[];
}

// A body contract written as JSON Schema documents rather than as Zod. `bundle.schema` is the
// entry; `bundle.defs` holds the documents it refers to, keyed by the name its `$ref`s use.
export interface JsonSchemaSource {
  title: string;
  command: readonly string[];
  bundle: JsonSchemaBundle;
}

interface JsonSchemaBundle {
  schema: unknown;
  defs: Readonly<Record<string, unknown>>;
}

type BodyPredicate = (body: unknown) => boolean;

export interface EmbeddedQuery {
  resource: string;
  path: readonly string[];
  when: BodyPredicate | null;
  documents: JsonSchemaSource;
}

interface ZodContract {
  kind: "zod";
  schema: ZodType;
  embedded: readonly EmbeddedQuery[];
}

interface DocumentsContract {
  kind: "documents";
  source: JsonSchemaSource;
}

export type SchemaContract = ZodContract | DocumentsContract;

export interface MetabaseAugment {
  examples: readonly string[];
  details: string | null;
  // Prose only the reference page prints, after `details`: background, links and tables for a
  // person. Help, read mostly by agents, prints `details` alone.
  docs: string | null;
  skills: readonly SkillPointer[];
  // The task group of each subcommand, by registry key; `null` when the subcommands are not grouped.
  subCommandGroups: Readonly<Record<string, TaskGroupKey>> | null;
  input: SchemaContract | null;
  outputSchema: ZodType | null;
  requires: CommandRequirements | null;
  // The command reads the words after `--` itself and tells a typed `--` from none, so the entry
  // inserts none into its argv.
  readsWordsAfterSeparator: boolean;
}

const augments = new WeakMap<object, MetabaseAugment>();

export function setMetabaseAugment(cmd: object, augment: MetabaseAugment): void {
  augments.set(cmd, augment);
}

export function getMetabaseAugment(cmd: object): MetabaseAugment | null {
  return augments.get(cmd) ?? null;
}
