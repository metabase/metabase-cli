import { createServer, type Server } from "node:http";

import { createClient, type MetabaseClient } from "@metabase/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { importCommit } from "./metabase";
import { StageError } from "./stage";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const OTHER_COMMIT = "fedcba9876543210fedcba9876543210fedcba98";
const NO_INTERRUPT = new AbortController().signal;
const NO_CONTENT = 204;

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

interface StageFailure {
  stage: string;
  message: string;
}

let server: Server;
let admin: MetabaseClient;
// The last task the fake answers with, or null for none.
let lastTask: unknown = null;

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
    } else if (route === "GET /api/ee/remote-sync/current-task" && lastTask !== null) {
      answer(lastTask);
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
