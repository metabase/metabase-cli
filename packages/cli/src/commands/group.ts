import { defineCommand } from "citty";
import type { CommandDef, CommandMeta, SubCommandsDef } from "citty";

import { setMetabaseAugment, type SkillPointer } from "../runtime/command-augment";

interface CommandGroupDef {
  name: string;
  description: string;
  alias?: string;
  defaultCommand?: string;
  details?: string;
  // Unlike a command's, a group's docs may hold `##` headings: its reference page prints them
  // before the commands, each of which opens a `##` section of its own.
  docs?: string;
  skills?: readonly SkillPointer[];
  subCommands: SubCommandsDef;
}

export function defineCommandGroup(def: CommandGroupDef): CommandDef {
  const meta: CommandMeta = { name: def.name, description: def.description };
  if (def.alias !== undefined) {
    meta.alias = def.alias;
  }
  const commandDef: CommandDef = { meta, subCommands: def.subCommands };
  if (def.defaultCommand !== undefined) {
    commandDef.default = def.defaultCommand;
  }
  const cmd = defineCommand(commandDef);
  setMetabaseAugment(cmd, {
    examples: [],
    details: def.details ?? null,
    docs: def.docs ?? null,
    skills: def.skills ?? [],
    subCommandGroups: null,
    input: null,
    outputSchema: null,
    requires: null,
    readsWordsAfterSeparator: false,
  });
  return cmd;
}
