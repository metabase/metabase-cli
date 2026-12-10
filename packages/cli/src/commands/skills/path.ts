import { z } from "zod";

import type { ResourceView } from "../../output/view";

import {
  findSkillByName,
  loadAllSkills,
  loadVisibleSkills,
  type SkillInfo,
} from "../../core/skills";
import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { windowList } from "../../output/window";
import { listFlags, outputFlags } from "../flags";
import { defineMetabaseCommand } from "../runtime";

const SkillPath = z.object({
  name: z.string(),
  dir: z.string(),
});
type SkillPathJson = z.infer<typeof SkillPath>;

const SkillPathListEnvelope = listEnvelopeSchema(SkillPath);

const skillPathView: ResourceView<SkillPathJson> = {
  compactPick: SkillPath,
  tableColumns: [
    { key: "name", label: "Name" },
    { key: "dir", label: "Path" },
  ],
};

export default defineMetabaseCommand({
  meta: {
    name: "path",
    description: "Print the absolute path to a skill, or to every skill",
  },
  details:
    "Useful when an agent needs to read a skill's `SKILL.md` or its references from disk directly.",
  requires: null,
  args: {
    ...outputFlags,
    ...listFlags,
    name: {
      type: "positional",
      description: "Skill name (omit to list every non-hidden skill)",
      required: false,
    },
  },
  outputSchema: SkillPathListEnvelope,
  examples: ["mb skills path", "mb skills path core", "mb skills path core --json"],
  run({ args, ctx }) {
    const items =
      args.name === undefined
        ? loadVisibleSkills().map(toSkillPath)
        : [toSkillPath(findSkillByName(loadAllSkills(), args.name))];
    renderList(windowList(items, ctx.range), skillPathView, ctx);
  },
});

function toSkillPath(info: SkillInfo): SkillPathJson {
  return { name: info.name, dir: info.dir };
}
