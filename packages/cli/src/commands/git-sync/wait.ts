import { DEFAULT_INTERVAL_MS, DEFAULT_TIMEOUT_MS } from "@metabase/client/poll";

import { withProgress } from "../../output/progress";
import { renderSummary, renderVerdict } from "../../output/render";
import { syncTaskView } from "../../output/views/git-sync";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { parseWaitSchedule } from "../wait-flags";

import {
  formatSyncTask,
  syncTaskIdleView,
  SyncTaskIdle,
  SyncTaskOrIdle,
  taskFailure,
  taskPollOptions,
} from "./sync-task";

export const WaitResult = SyncTaskOrIdle;

export default defineMetabaseCommand({
  meta: {
    name: "wait",
    description: "Poll the current git-sync task until it reaches a terminal status",
  },
  details:
    'Returns `{ "status": "idle" }` at once when no task has ever run, and the most recent task when it has already ended. Exits 0 when the task ends `successful` or `cancelled`, and 1 when it ends `errored`, `timed-out` or `conflict`.',
  requires: ["gitSync.waitForTask"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    timeout: {
      type: "string",
      description: "Polling timeout in ms",
      default: String(DEFAULT_TIMEOUT_MS),
    },
    interval: {
      type: "string",
      description: "First polling interval in ms; the delay doubles after each poll",
      default: String(DEFAULT_INTERVAL_MS),
    },
  },
  outputSchema: WaitResult,
  examples: ["mb git-sync wait", "mb git-sync wait --timeout 300000 --json"],
  async run({ args, ctx, getClient }) {
    const schedule = parseWaitSchedule(args);
    const mb = await getClient();
    const final = await withProgress(ctx.format, "Waiting for the git-sync task", (report) =>
      mb.gitSync.waitForTask(taskPollOptions(schedule, report)),
    );

    if (final === null) {
      const idle: SyncTaskIdle = { status: "idle" };
      renderSummary(idle, syncTaskIdleView, "No git-sync task is running.", ctx);
      return;
    }

    renderVerdict(
      {
        item: final,
        view: syncTaskView,
        summaryText: formatSyncTask(final),
        failure: taskFailure(final, "task"),
      },
      ctx,
    );
  },
});
