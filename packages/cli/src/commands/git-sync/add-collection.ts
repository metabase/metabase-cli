import { SyncSettingsUpdateResult } from "@metabase/client/domain/git-sync";

import { renderSummary } from "../../output/render";
import { syncSettingsUpdateView } from "../../output/views/git-sync";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export { SyncSettingsUpdateResult };

export default defineMetabaseCommand({
  meta: {
    name: "add-collection",
    description: "Mark a collection as git-synced; cascades to descendants by location prefix",
  },
  details:
    "Metabase 66 and newer take only a top-level collection that isn't personal, and refuse any other with 400. Every server refuses a toggle while `remote-sync-type` is `read-only`.",
  docs: "`read-only` is the default for `remote-sync-type`: switch first with `mb setting set remote-sync-type '\"read-write\"'`. Returns `{ success, task_id? }`, with `task_id` only when the change starts a follow-up task on the server.",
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
