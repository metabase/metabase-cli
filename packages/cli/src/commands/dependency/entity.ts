import { DependencyType } from "@metabase/client/domain/dependency";

import { parseEnumFlag } from "../parse-enum";
import { featureMention } from "../../runtime/command-help";

export const entityArgs = {
  type: {
    type: "positional",
    description: `Entity kind (${DependencyType.options.join(" | ")}). A \`measure\` needs ${featureMention("measureDependencyGraph")}, an \`action\` ${featureMention("actionDependencyGraph")}`,
    required: true,
  },
  id: { type: "positional", description: "Entity id", required: true },
} as const;

export function parseDependencyType(value: string): DependencyType {
  return parseEnumFlag(value, DependencyType, "type");
}
