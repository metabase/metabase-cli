import { z } from "zod";

import type { ResourceView } from "../../output/view";

import { resolveProfileName } from "../../core/config";
import { readSkillServer, skillProfile } from "../../core/skill-server";
import { loadVisibleSkills, selectForProfile } from "../../core/skills";
import { renderListWithExtras } from "../../output/render";
import {
  renderSkillList,
  skillFilterNotices,
  UnavailableSkills,
  unfilteredFlag,
} from "../../output/skill-list";
import { listEnvelopeSchemaWithExtras } from "../../output/types";
import { windowList } from "../../output/window";
import { warn } from "../../output/notice";
import { listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

const SkillSummary = z.object({
  name: z.string(),
  description: z.string(),
});
type SkillSummaryJson = z.infer<typeof SkillSummary>;

export const SkillListEnvelope = listEnvelopeSchemaWithExtras(SkillSummary, {
  unavailable: UnavailableSkills,
});

const skillSummaryView: ResourceView<SkillSummaryJson> = {
  compactPick: SkillSummary,
  tableColumns: [
    { key: "name", label: "Name" },
    { key: "description", label: "Description" },
  ],
};

export default defineMetabaseCommand({
  meta: {
    name: "list",
    description: "List CLI-bundled skills",
  },
  details:
    "Always consult the matching skill before acting on a task: the skills are the source of truth for every workflow. Skills the server can't use are left out. The server is the one the command would connect to, the one MB_URL names or else the profile's: as the profile last recorded it, else probed without a credential; when it cannot be read, nothing is left out and a notice on stderr says why. `--unfiltered` lists every skill.",
  requires: [],
  args: { ...outputFlags, ...listFlags, ...profileFlag, ...unfilteredFlag },
  outputSchema: SkillListEnvelope,
  examples: ["mb skills list", "mb skills list --json", "mb skills list --unfiltered"],
  async run({ args, ctx }) {
    const profileName = resolveProfileName(args.profile);
    const server = args.unfiltered === true ? null : await readSkillServer(profileName);
    const profile = skillProfile(server);
    const selection = selectForProfile(loadVisibleSkills(), profile);
    const items: SkillSummaryJson[] = selection.skills.map((s) => ({
      name: s.name,
      description: s.description,
    }));
    const envelope = windowList(items, ctx.range);
    if (ctx.format === "json" || ctx.fields !== undefined || ctx.full) {
      renderListWithExtras(envelope, { unavailable: selection.unavailable }, skillSummaryView, ctx);
    } else {
      renderSkillList(envelope.data, ctx.maxBytes);
    }
    for (const notice of skillFilterNotices(selection.unavailable, { profileName, server })) {
      warn(notice);
    }
  },
});
