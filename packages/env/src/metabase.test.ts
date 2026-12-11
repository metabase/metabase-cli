import { createServer, type Server } from "node:http";

import { createClient, type MetabaseClient } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Connection } from "./connection";
import { connectDatabase, importCommit, type SyncWait, waitForIdleRemoteSync } from "./metabase";
import { StageError } from "./stage";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const OTHER_COMMIT = "fedcba9876543210fedcba9876543210fedcba98";
const NO_INTERRUPT = new AbortController().signal;
const NO_CONTENT = 204;
const DATABASE = { id: 7, name: "Warehouse", engine: "postgres" };
const WAREHOUSE: Connection = {
  input: { name: "Warehouse", engine: "postgres", details: {} },
  secrets: [],
};
// Longer than a read's time limit below, so the read times out before the answer comes.
const LATE_ANSWER_MS = 1_000;

// A Metabase 66 tracking mb-env's branch read-only, already at the branch's tip: its import starts
// no task. What its last task says is the test's to set.
const PROPERTIES = {
  version: { tag: "v1.66.0" },
  "token-features": { remote_sync: true },
  "git-sync-enabled": true,
  "git-sync-type": "read-only",
  "git-sync-branch": "mb-env",
};
const ALREADY_UP_TO_DATE = { status: "success", task_id: null, message: "Already up to date" };

function finishedImport(version: string): unknown {
  return {
    id: 1,
    sync_task_type: "import",
    status: "successful",
    progress: 1,
    started_at: "2026-12-10T00:00:00Z",
    ended_at: "2026-12-10T00:00:01Z",
    version,
    error_message: null,
    outcome: null,
    initiated_by_user: null,
    last_heartbeat_at: null,
  };
}

function runningImport(): unknown {
  return {
    id: 1,
    sync_task_type: "import",
    status: "running",
    progress: null,
    started_at: "2026-12-10T00:00:00Z",
    ended_at: null,
    version: null,
    error_message: null,
    outcome: null,
    initiated_by_user: null,
    last_heartbeat_at: null,
  };
}

interface StageFailure {
  stage: string;
  message: string;
}

let server: Server;
let admin: MetabaseClient;
// The last task the fake answers with, or null for none.
let lastTask: unknown = null;
// Whether the fake answers a read of the database's sync, which never completes, at once or late.
let syncReadsLate = false;
// How many reads of the current task find one running, as 1.64 runs its boot-time import, and
// whether each such read is answered late.
let runningReads = 0;
let taskReadsLate = false;

beforeAll(async () => {
  server = createServer((request, response) => {
    const route = `${String(request.method)} ${String(request.url).split("?")[0]}`;
    const answer = (body: unknown): void => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (route === "GET /api/session/properties") {
      answer(PROPERTIES);
    } else if (route === "GET /api/user/current") {
      answer({ is_superuser: true, worktree: null });
    } else if (route === "POST /api/ee/remote-sync/import") {
      answer(ALREADY_UP_TO_DATE);
    } else if (route === "GET /api/ee/remote-sync/current-task" && runningReads > 0) {
      runningReads -= 1;
      setTimeout(() => answer(runningImport()), taskReadsLate ? LATE_ANSWER_MS : 0);
    } else if (route === "GET /api/ee/remote-sync/current-task" && lastTask !== null) {
      answer(lastTask);
    } else if (route === "POST /api/database") {
      answer(DATABASE);
    } else if (route === `GET /api/database/${String(DATABASE.id)}`) {
      const syncing = { ...DATABASE, initial_sync_status: "incomplete" };
      setTimeout(() => answer(syncing), syncReadsLate ? LATE_ANSWER_MS : 0);
    } else if (route === "GET /api/ee/remote-sync/current-task") {
      response.writeHead(NO_CONTENT);
      response.end();
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the fake Metabase has no port");
  }
  admin = createClient(
    {
      url: `http://127.0.0.1:${String(address.port)}`,
      credential: { kind: "apiKey", apiKey: "mb_fake" },
    },
    { userAgent: "mb-env-test" },
  );
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function importFailure(): Promise<StageFailure | null> {
  try {
    await importCommit(admin, COMMIT, NO_INTERRUPT);
    return null;
  } catch (error) {
    if (error instanceof StageError) {
      return { stage: error.stage, message: error.message };
    }
    throw error;
  }
}

describe("importCommit when Metabase starts no import", () => {
  it("accepts it when Metabase's last import holds the commit", async () => {
    lastTask = finishedImport(COMMIT);

    expect(await importFailure()).toBe(null);
  });

  it("refuses it when Metabase's last import holds another commit", async () => {
    lastTask = finishedImport(OTHER_COMMIT);

    expect(await importFailure()).toEqual({
      stage: "import",
      message: "Metabase started no import: Already up to date",
    });
  });

  it("refuses it when Metabase has no task at all", async () => {
    lastTask = null;

    expect(await importFailure()).toEqual({
      stage: "import",
      message: "Metabase started no import: Already up to date",
    });
  });
});

async function connectFailure(wait: Omit<SyncWait, "signal">): Promise<StageFailure | null> {
  try {
    await connectDatabase(admin, WAREHOUSE, { ...wait, signal: NO_INTERRUPT });
    return null;
  } catch (error) {
    if (error instanceof StageError) {
      return { stage: error.stage, message: error.message };
    }
    throw error;
  }
}

describe("connectDatabase waiting on a first sync that does not finish", () => {
  it("names the sync when the whole wait runs out", async () => {
    syncReadsLate = false;

    expect(
      await connectFailure({ intervalMs: 20, timeoutMs: 200, requestTimeoutMs: 1_000 }),
    ).toEqual({
      stage: "setup",
      message: "Warehouse did not finish its first sync within 0.2s",
    });
  });

  it("gives one read's own timeout, not the sync's, when that read runs out of time", async () => {
    syncReadsLate = true;

    const failure = await connectFailure({
      intervalMs: 20,
      timeoutMs: 20_000,
      requestTimeoutMs: 100,
    });

    expect(failure?.stage).toBe("setup");
    expect(failure?.message).toContain("could not connect Warehouse: ");
    expect(failure?.message).toContain("Request timed out after 100ms");
    expect(failure?.message).not.toContain("did not finish its first sync");
  });
});

async function idleWaitFailure(wait: Omit<SyncWait, "signal">): Promise<StageFailure | null> {
  try {
    await waitForIdleRemoteSync(admin, { ...wait, signal: NO_INTERRUPT });
    return null;
  } catch (error) {
    if (error instanceof StageError) {
      return { stage: error.stage, message: error.message };
    }
    throw error;
  }
}

describe("waitForIdleRemoteSync", () => {
  it("waits out a sync task Metabase runs, as 1.64 does as it boots", async () => {
    lastTask = null;
    taskReadsLate = false;
    runningReads = 2;

    const failure = await idleWaitFailure({
      intervalMs: 20,
      timeoutMs: 5_000,
      requestTimeoutMs: 1_000,
    });

    expect({ failure, runningReads }).toEqual({ failure: null, runningReads: 0 });
  });

  it("names the whole wait when it runs out", async () => {
    lastTask = null;
    taskReadsLate = false;
    runningReads = Number.MAX_SAFE_INTEGER;
    try {
      expect(
        await idleWaitFailure({ intervalMs: 20, timeoutMs: 200, requestTimeoutMs: 1_000 }),
      ).toEqual({ stage: "import", message: "Metabase's own sync task still ran after 0.2s" });
    } finally {
      runningReads = 0;
    }
  });

  it("gives one read's own timeout, not the wait's, when that read runs out of time", async () => {
    lastTask = null;
    // Every read late, the client's retries of a timed-out read included.
    taskReadsLate = true;
    runningReads = Number.MAX_SAFE_INTEGER;
    try {
      const failure = await idleWaitFailure({
        intervalMs: 20,
        timeoutMs: 20_000,
        requestTimeoutMs: 100,
      });

      expect(failure?.stage).toBe("import");
      expect(failure?.message).toContain("waiting for Metabase's own sync task failed: ");
      expect(failure?.message).toContain("Request timed out after 100ms");
      expect(failure?.message).not.toContain("still ran after");
    } finally {
      taskReadsLate = false;
      runningReads = 0;
    }
  });
});
