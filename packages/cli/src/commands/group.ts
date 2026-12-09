import { defineCommand } from "citty";
import type { CommandDef, CommandMeta, SubCommandsDef } from "citty";

import {
  setDeprecatedAlias,
  setMetabaseAugment,
  type SkillPointer,
} from "../runtime/command-augment";

interface CommandGroupDef {
  name: string;
  description: string;
  alias?: string;
  deprecatedAlias?: string;
  defaultCommand?: string;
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
  if (def.deprecatedAlias !== undefined) {
    setDeprecatedAlias(cmd, def.deprecatedAlias);
  }
  setMetabaseAugment(cmd, {
    examples: [],
    details: null,
    skills: def.skills ?? [],
    input: null,
    outputSchema: null,
    requires: null,
  });
  return cmd;
}
