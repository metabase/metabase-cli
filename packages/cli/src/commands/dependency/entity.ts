import { DependencyType } from "@metabase/client/domain/dependency";

import { choiceArg } from "../../runtime/citty";
import { parseEnumFlag } from "../parse-enum";
import { featureMention } from "../../runtime/command-help";

// Every argument that takes an entity kind prints it, so each names what the newer kinds need.
export const KIND_FEATURE_NOTE = `A \`measure\` needs ${featureMention("measureDependencyGraph")}, an \`action\` ${featureMention("actionDependencyGraph")}, a \`data-app\` ${featureMention("dataAppDependencyGraph")}, a data test or \`test-fixture\` ${featureMention("dataTestDependencyGraph")}`;

export const entityArgs = {
  type: choiceArg(
    {
      type: "positional",
      description: `Entity kind (${DependencyType.options.join(" | ")}). ${KIND_FEATURE_NOTE}`,
      required: true,
    },
    DependencyType.options,
  ),
  id: { type: "positional", description: "Entity id", required: true },
} as const;

export function parseDependencyType(value: string): DependencyType {
  return parseEnumFlag(value, entityArgs.type, "type");
}
