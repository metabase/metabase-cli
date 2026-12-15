import { describe, expect, it } from "vitest";

import { SyncTask } from "@metabase/client/domain/git-sync";

import { formatSyncTask, taskFailure } from "./sync-task";

function task(overrides: Partial<SyncTask>): SyncTask {
  return SyncTask.parse({
    id: 3,
    sync_task_type: "export",
    status: "running",
    progress: null,
    started_at: "2026-05-21T00:00:00Z",
    outcome: null,
    initiated_by_user: null,
    last_heartbeat_at: null,
    ...overrides,
  });
}

describe("formatSyncTask", () => {
  it("renders a running export with its progress as a rounded percent", () => {
    expect(formatSyncTask(task({ status: "running", progress: 0.45 }))).toBe(
      "Export task #3 is running (45%).",
    );
  });

  it("omits the percent when a running task reports no progress", () => {
    expect(formatSyncTask(task({ sync_task_type: "import", id: 7, progress: null }))).toBe(
      "Import task #7 is running.",
    );
  });

  it("renders a succeeded task", () => {
    expect(formatSyncTask(task({ status: "successful" }))).toBe("Export task #3 succeeded.");
  });

  it("appends the error message for an errored task", () => {
    expect(formatSyncTask(task({ status: "errored", error_message: "remote rejected" }))).toBe(
      "Export task #3 errored: remote rejected.",
    );
  });

  it("renders a cancelled task without an error suffix", () => {
    expect(formatSyncTask(task({ sync_task_type: "import", id: 5, status: "cancelled" }))).toBe(
      "Import task #5 was cancelled.",
    );
  });
});

describe("taskFailure", () => {
  it("names the verb, the status and the server's message for a failed task", () => {
    const failure = taskFailure(
      task({ status: "errored", error_message: "remote rejected" }),
      "export",
    );
    expect(failure?.(null)).toBe("git-sync export errored: remote rejected");
  });

  it("leaves out a detail suffix when the server reported no message", () => {
    expect(taskFailure(task({ status: "conflict" }), "import")?.(null)).toContain(
      "git-sync import conflict",
    );
  });

  it("names the divergence and points a conflict at the remedies rather than a retry", () => {
    expect(taskFailure(task({ status: "conflict", conflicts: [] }), "export")?.(null)).toBe(
      "git-sync export conflict: the remote branch changed since the last sync. Never retry it: the server may count the remote's commit as synced, so a retry, --merge included, may not see its changes. Keep the remote's side with import --force, Metabase's with export --force, or both through a reviewed PR from a new branch: see `mb skills get git-sync`, \"After a conflict task\".",
    );
  });

  it("names the server's conflict labels ahead of the remedy", () => {
    const failure = taskFailure(
      task({ status: "conflict", conflicts: ["Card A (collections/a.yaml)"] }),
      "export",
    );
    expect(failure?.(null)).toContain(
      "git-sync export conflict: Card A (collections/a.yaml). Never retry it:",
    );
  });

  it("is null for a cancelled task, which is not a failure", () => {
    expect(taskFailure(task({ status: "cancelled" }), "task")).toBeNull();
  });

  it("is null when the server has no task at all", () => {
    expect(taskFailure(null, "task")).toBeNull();
  });
});
