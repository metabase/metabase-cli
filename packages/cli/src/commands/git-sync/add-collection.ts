import { SyncSettingsUpdateResult } from "@metabase/client/domain/git-sync";

import { renderSummary } from "../../output/render";
import { syncSettingsUpdateView } from "../../output/views/git-sync";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export { SyncSettingsUpdateResult };

export default defineMetabaseCommand({
  meta: {
    name: "add-collection",
    description: "Mark a collection as git-synced; cascades to descendants by location prefix",
  },
  details: [
    `A server with ${featureMention("remoteSyncFlagsTopLevelOnly")} takes only a top-level collection that isn't personal, and refuses any other with 400.`,
    "Every server refuses a toggle while the sync type is `read-only`, the default: switch first with `mb setting set remote-sync-type '\"read-write\"'`.",
    `A server with ${featureMention("gitSyncSettingNames")} names that setting \`git-sync-type\`.`,
  ].join(" "),
  docs: "Returns `{ success, task_id? }`, with `task_id` only when the change starts a follow-up task on the server.",
  requires: ["gitSync.setCollectionSynced"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "positional", description: "Collection id (positive integer)", required: true },
  },
  outputSchema: SyncSettingsUpdateResult,
  examples: [
    "mb git-sync add-collection 12",
    "mb git-sync add-collection 12 --json --profile prod",
  ],
  async run({ args, ctx, getClient }) {
    const collectionId = parseId(args.id, "id");
    const mb = await getClient();
    const result = await mb.gitSync.setCollectionSynced(collectionId, true);
    const taskPart = result.task_id !== undefined ? ` (task #${result.task_id})` : "";
    const message = result.success
      ? `Collection ${collectionId} is now git-synced${taskPart}.`
      : `Could not update git-sync setting for collection ${collectionId}.`;
    renderSummary(result, syncSettingsUpdateView, message, ctx);
  },
});
