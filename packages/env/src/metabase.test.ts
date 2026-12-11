import { createServer, type Server } from "node:http";

import { createClient } from "@metabase/client";
import { afterEach, describe, expect, it } from "vitest";

import { waitForIdleRemoteSync } from "./metabase";

const RUNNING_ANSWERS = 2;

let server: Server | null = null;

afterEach(async () => {
  const closing = server;
  server = null;
  if (closing !== null) {
    await new Promise((resolve) => closing.close(resolve));
  }
});

function bootImport(status: string) {
  return {
    id: 1,
    sync_task_type: "import",
    status,
    progress: null,
    started_at: "2026-12-11T00:00:00Z",
    outcome: null,
  };
}

interface BootingMetabase {
  url: string;
  asked: () => number;
}

// A 1.64 Metabase importing the tracked branch as it booted: its task runs for the first answers.
async function bootingMetabase(): Promise<BootingMetabase> {
  let asked = 0;
  const listening = createServer((request, response) => {
    const answer = (body: unknown): void => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.url?.startsWith("/api/session/properties") === true) {
      answer({ version: { tag: "v1.64.11" }, "token-features": { remote_sync: true } });
      return;
    }
    if (request.url === "/api/ee/remote-sync/current-task") {
      asked += 1;
      answer(bootImport(asked > RUNNING_ANSWERS ? "successful" : "running"));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  server = listening;
  await new Promise<void>((resolve) => listening.listen(0, "127.0.0.1", resolve));
  const address = listening.address();
  if (address === null || typeof address === "string") {
    throw new Error("the fake Metabase listens on no port");
  }
  return { url: `http://127.0.0.1:${String(address.port)}`, asked: () => asked };
}

describe("waitForIdleRemoteSync", () => {
  it("waits out the import a 1.64 Metabase runs as it boots", async () => {
    const { url, asked } = await bootingMetabase();
    const signal = new AbortController().signal;
    const admin = createClient(
      { url, credential: { kind: "apiKey", apiKey: "mb_test" } },
      { userAgent: "mb-env-test", signal },
    );

    await waitForIdleRemoteSync(admin, signal);

    expect(asked()).toBe(RUNNING_ANSWERS + 1);
  });
});
