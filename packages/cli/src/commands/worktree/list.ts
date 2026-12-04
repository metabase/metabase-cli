import { WorktreeCompact } from "@metabase/client/domain/worktree";

import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { worktreeView } from "../../output/views/worktree";
import { windowList } from "../../output/window";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export const WorktreeListEnvelope = listEnvelopeSchema(WorktreeCompact);

export default defineMetabaseCommand({
  meta: { name: "list", description: "List remote-sync worktrees" },
  details:
    "Lists the worktrees other than the main app, ordered by branch, each with the users who checked it out (`--full` adds its creator). Admins only. Worktrees exist from Metabase 66 with the `remote_sync` token; older servers have none and refuse the command.",
  requires: ["worktree.list"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
  },
  outputSchema: WorktreeListEnvelope,
  examples: ["mb worktree list", "mb worktree list --json"],
  async run({ ctx, getClient }) {
    const client = await getClient();
    const { data, total } = await client.worktree.list();
    renderList(windowList(data, ctx.range, total), worktreeView, ctx);
  },
});
