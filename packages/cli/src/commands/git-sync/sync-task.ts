import { z } from "zod";

import { isSyncTaskFailed, SyncTask } from "@metabase/client/domain/git-sync";
import type { PollOptions } from "@metabase/client/poll";

import type { ProgressReport } from "../../output/progress";
import { type VerdictFailure, verdictFailure } from "../../output/render";
import type { ResourceView } from "../../output/view";
import type { WaitSchedule } from "../wait-flags";

export const SyncTaskIdle = z.object({ status: z.literal("idle") });
export type SyncTaskIdle = z.infer<typeof SyncTaskIdle>;

export const SyncTaskOrIdle = z.union([SyncTask, SyncTaskIdle]);
export type SyncTaskOrIdle = z.infer<typeof SyncTaskOrIdle>;

export const syncTaskIdleView: ResourceView<SyncTaskIdle> = {
  compactPick: SyncTaskIdle,
  tableColumns: [{ key: "status", label: "Status" }],
};

// What the help of each command that waits for its task says of its exit.
export const WAITS_FOR_TASK =
  "The command waits for its task and exits as `mb git-sync wait` does; --no-wait returns once the task starts.";

// A sync of a large instance runs for minutes and reports the same status for most of them, so the
// wait backs off rather than spending a request per interval on an answer that will not have moved.
export function taskPollOptions(
  schedule: WaitSchedule,
  report: ProgressReport,
): PollOptions<SyncTask | null> {
  return {
    ...schedule,
    backoff: "exponential",
    onPoll: ({ value }) => report(value === null ? null : taskState(value)),
  };
}

function taskState(task: SyncTask): string {
  return taskPercent(task) ?? task.status;
}

function taskPercent(task: SyncTask): string | null {
  return task.progress === null ? null : `${Math.round(task.progress * 100)}%`;
}

// Some servers record the remote commit a conflicted task saw as the last sync, and no feature rule
// tells them apart, so after a conflict neither a retry nor a merge may detect the remote's changes.
const CONFLICT_REMEDY =
  "Never retry it: the server may count the remote's commit as synced, so a retry, --merge included, may not see its changes. Keep the remote's side with import --force, Metabase's with export --force, or both through a reviewed PR from a new branch: see `mb skills get git-sync`, \"After a conflict task\".";

// A plain export that finds the remote moved on ends in conflict with no entity to name: the
// divergence itself is the conflict.
const DIVERGED_EXPORT = "the remote branch changed since the last sync";

// What a task that ended failed reports, or null for one that did not fail.
export function taskFailure(final: SyncTask | null, verb: string): VerdictFailure | null {
  if (final === null || !isSyncTaskFailed(final.status)) {
    return null;
  }
  const failure = withDetail(`git-sync ${verb} ${final.status}`, taskDetail(final));
  if (final.status === "conflict") {
    return verdictFailure(`${sentence(failure)} ${CONFLICT_REMEDY}`);
  }
  return verdictFailure(failure);
}

// A task that ends in conflict carries no error message: the labels of the entities it conflicted
// on are its only account of what went wrong.
function taskDetail(task: SyncTask): string | null {
  if (task.error_message) {
    return task.error_message;
  }
  const conflicts = task.conflicts ?? null;
  if (conflicts !== null && conflicts.length > 0) {
    return conflicts.join("; ");
  }
  if (task.status === "conflict" && task.sync_task_type === "export") {
    return DIVERGED_EXPORT;
  }
  return null;
}

function withDetail(head: string, detail: string | null): string {
  return detail === null ? head : `${head}: ${detail}`;
}

// Server messages and conflict labels may already end a sentence.
function sentence(text: string): string {
  return text.endsWith(".") ? text : `${text}.`;
}

export function formatSyncTask(task: SyncTask): string {
  const kind = task.sync_task_type === "export" ? "Export" : "Import";
  const label = `${kind} task #${task.id}`;
  const detail = taskDetail(task);
  switch (task.status) {
    case "running": {
      const percent = taskPercent(task);
      return percent === null ? `${label} is running.` : `${label} is running (${percent}).`;
    }
    case "successful": {
      return `${label} succeeded.`;
    }
    case "errored": {
      return sentence(withDetail(`${label} errored`, detail));
    }
    case "timed-out": {
      return sentence(withDetail(`${label} timed out`, detail));
    }
    case "conflict": {
      return sentence(withDetail(`${label} hit conflicts`, detail));
    }
    case "cancelled": {
      return `${label} was cancelled.`;
    }
  }
}
