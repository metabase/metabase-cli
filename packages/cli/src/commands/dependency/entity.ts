import { DependencyType } from "@metabase/client/domain/dependency";

import { choiceArg } from "../../runtime/citty";
import { parseEnumFlag } from "../parse-enum";
import { featureMention } from "../../runtime/command-help";

export const entityArgs = {
  type: choiceArg(
    {
      type: "positional",
      description: `Entity kind (${DependencyType.options.join(" | ")}). A \`measure\` needs ${featureMention("measureDependencyGraph")}, an \`action\` ${featureMention("actionDependencyGraph")}`,
      required: true,
    },
    DependencyType.options,
  ),
  id: { type: "positional", description: "Entity id", required: true },
} as const;

export function parseDependencyType(value: string): DependencyType {
  return parseEnumFlag(value, entityArgs.type, "type");
}
