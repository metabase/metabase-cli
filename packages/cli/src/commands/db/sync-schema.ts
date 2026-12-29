import { DatabaseSyncResult } from "@metabase/client/domain/database";

import { withProgress } from "../../output/progress";
import { renderSaved } from "../../output/render";
import { databaseSyncResultView } from "../../output/views/database";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";
import { parseWaitFlags, waitFlags } from "../wait-flags";

export default defineMetabaseCommand({
  meta: {
    name: "sync-schema",
    description: "Trigger a manual schema sync for a database",
  },
  details:
    'Queues an async schema sync and returns immediately with `{ id, status: "ok" }`, which doesn\'t mean the sync is done. Pass --wait to poll the database until its initial_sync_status reports `complete` (a database that has already finished its initial sync returns at once) and add `initial_sync_status` to the output. To wait for a specific newly-materialized transform table to register, prefer `mb transform run <id> --sync`.',
  requires: ["database.syncSchema"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...waitFlags,
    id: { type: "positional", description: "Database id", required: true },
  },
  outputSchema: DatabaseSyncResult,
  examples: ["mb db sync-schema 1", "mb db sync-schema 1 --wait --json"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const wait = parseWaitFlags(args);
    const client = await getClient();
    const result = wait.enabled
      ? await withProgress(ctx.format, `Syncing the schema of database ${id}`, (report) =>
          client.database.syncSchema(id, {
            wait: {
              ...wait.schedule,
              onPoll: ({ value }) => report(value.initial_sync_status ?? null),
            },
          }),
        )
      : await client.database.syncSchema(id);

    const summary = wait.enabled
      ? `Schema sync for database ${id} complete.`
      : `Schema sync queued for database ${id}.`;
    renderSaved(result, databaseSyncResultView, summary, ctx);
  },
});
