import { DependencyBackfillStatus } from "@metabase/client/domain/dependency";

import { renderItem } from "../../output/render";
import { dependencyBackfillStatusView } from "../../output/views/dependency";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "backfill-status",
    description: "Show whether the dependency graph covers every entity",
  },
  details:
    "`complete` is true when no entity awaits the computation of its dependencies. `failed` lists the entities (`{ type, id }`) the background job gave up on until they change; they do not count as awaiting, so the graph is whole only when `complete` is true and `failed` is empty. A server older than Metabase v66 does not report them and answers `failed: null`. From Metabase v65 only a superuser may read the status; older servers answer any user.",
  requires: ["dependency.backfillStatus"],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags },
  outputSchema: DependencyBackfillStatus,
  examples: ["mb dependency backfill-status", "mb dependency backfill-status --json"],
  async run({ ctx, getClient }) {
    const client = await getClient();
    const status = await client.dependency.backfillStatus();
    renderItem(status, dependencyBackfillStatusView, ctx);
  },
});
