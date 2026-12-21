import { z } from "zod";

import type { ResourceView } from "../../output/view";

import {
  findSkillByName,
  loadAllSkills,
  loadVisibleSkills,
  type SkillInfo,
} from "../../core/skills";
import { renderList, writeText } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { windowList } from "../../output/window";
import { listFlags, outputFlags } from "../flags";
import { defineMetabaseCommand } from "../runtime";

const SkillPath = z.object({
  name: z.string(),
  dir: z.string(),
});
type SkillPathJson = z.infer<typeof SkillPath>;

export const SkillPathListEnvelope = listEnvelopeSchema(SkillPath);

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
    "Useful when an agent needs to read a skill's `SKILL.md` or its references from disk directly. It prints text, on a terminal or not, unless you pass `--json` or `--format json`: a named skill's folder alone, as `dir=$(mb skills path core)` reads it, or a table of every skill.",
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
    // A path is read by a shell or a person, so it prints as text off a terminal too, where every
    // other command prints JSON; a program asks for JSON by name.
    const json = args.json === true || args.format === "json";
    if (args.name !== undefined && !json) {
      writeText(findSkillByName(loadAllSkills(), args.name).dir);
      return;
    }
    const items =
      args.name === undefined
        ? loadVisibleSkills().map(toSkillPath)
        : [toSkillPath(findSkillByName(loadAllSkills(), args.name))];
    renderList(windowList(items, ctx.range), skillPathView, {
      ...ctx,
      format: json ? "json" : "text",
    });
  },
});

function toSkillPath(info: SkillInfo): SkillPathJson {
  return { name: info.name, dir: info.dir };
}
