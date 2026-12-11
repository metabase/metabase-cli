import { chmod, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isFileNotFoundError, parseJson, pollUntil } from "@metabase/client";
import { z } from "zod";

import { isErrno } from "../runtime/process";

export const STARTED_LINE = /Metabase is starting \(pid (\d+), run folder (.+)\)/;
const GONE_WITHIN_MS = 10_000;
const GONE_POLL_MS = 100;

// The JVM a run started, as its line names it.
export interface StartedJvm {
  pid: number;
  runFolder: string;
}

export interface Left {
  jvmAlive: boolean;
  runFolderLeft: boolean;
}

// What a fake Metabase answers, by method and path: a status and a JSON body, or an exit, as a JVM
// that dies answers. Its session properties report the instance id it got on stdin, as the JVM
// mb-env started does, unless the body names another. It logs each request it gets to a file.
interface FakeAnswer {
  status: number;
  body: unknown;
  // How long the first answer waits, as a JVM busy booting may.
  firstDelayMs?: number;
}
export type FakeRoutes = Readonly<Record<string, FakeAnswer | "exit">>;

export const HEALTHY: FakeRoutes = { "GET /api/health": { status: 200, body: { status: "ok" } } };
export const PROPERTIES = {
  version: { tag: "v1.66.0" },
  "mcp-enabled?": false,
  "ai-features-enabled?": false,
};
export const NOT_SET_UP = { ...PROPERTIES, "has-user-setup": false, "setup-token": "setup-token" };
// Setup and the API key answered, as a Metabase with no user yet answers them.
export const SETS_UP: FakeRoutes = {
  "POST /api/setup": { status: 200, body: { id: "session-id" } },
  "GET /api/permissions/group": {
    status: 200,
    body: [{ id: 2, name: "Administrators", magic_group_type: "admin", member_count: 1 }],
  },
  "POST /api/api-key": {
    status: 200,
    body: {
      id: 1,
      name: "mb-env",
      masked_key: "mb_****",
      group: { id: 2, name: "Administrators" },
      created_at: "2026-12-10T00:00:00Z",
      updated_at: "2026-12-10T00:00:00Z",
      unmasked_key: "mb_fake",
    },
  },
};
export const PROPERTIES_ROUTE = "GET /api/session/properties";
// No sync task running, nor any run before: what a Metabase answers before its first import.
export const NO_SYNC_TASK: FakeRoutes = {
  "GET /api/ee/remote-sync/current-task": { status: 204, body: null },
};
const RecordedRequest = z.object({ method: z.string(), path: z.string(), body: z.string() });

function fakeMetabase(routes: FakeRoutes, requests: string): string {
  return `
import { appendFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
const routes = ${JSON.stringify(routes)};
const options = readFileSync("/dev/stdin", "utf8");
const instanceId = /-Dmb\\.analytics\\.uuid=([0-9a-f-]+)/.exec(options)?.[1] ?? null;
const answered = new Set();
const server = createServer((request, response) => {
  let sent = "";
  request.on("data", (chunk) => { sent += chunk; });
  request.on("end", () => {
    const path = request.url.split("?")[0];
    appendFileSync(${JSON.stringify(requests)}, JSON.stringify({ method: request.method, path, body: sent }) + "\\n");
    const key = request.method + " " + path;
    const route = routes[key];
    if (route === "exit") {
      process.exit(3);
    }
    if (route === undefined) {
      response.writeHead(404);
      return response.end();
    }
    const body = key === ${JSON.stringify(PROPERTIES_ROUTE)} ? { "analytics-uuid": instanceId, ...route.body } : route.body;
    const delay = answered.has(key) ? 0 : (route.firstDelayMs ?? 0);
    answered.add(key);
    setTimeout(() => {
      response.writeHead(route.status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    }, delay);
  });
});
server.listen(0, "127.0.0.1", () => {
  console.log("Started oejs.ServerConnector@1{HTTP/1.1, (http/1.1)}{127.0.0.1:" + server.address().port + "}");
});
`;
}

// A fake `java` in `scratch/name`: the relay runs it in the JVM's place, with the JVM's arguments
// and its options on stdin, and its output becomes the log. Asked for its settings, as mb-env does
// before the boot, it names its own home as `java.home`. Answers the home.
export async function fakeJavaHome(scratch: string, name: string, script: string): Promise<string> {
  const home = join(scratch, name);
  const java = join(home, "bin", "java");
  await mkdir(join(home, "bin"), { recursive: true });
  const settings = `if [ "$1" = "-XshowSettings:properties" ]; then echo "    java.home = ${home}" >&2; exit 0; fi`;
  await writeFile(java, `#!/bin/sh\n${settings}\n${script}\n`);
  await chmod(java, 0o755);
  return home;
}

function requestsOf(scratch: string, name: string): string {
  return join(scratch, `${name}.requests`);
}

// A fake `java` in `scratch/name` running a fake Metabase that answers `routes`. Answers the home.
export async function fakeMetabaseHome(
  scratch: string,
  name: string,
  routes: FakeRoutes,
): Promise<string> {
  const script = join(scratch, `${name}.mjs`);
  await writeFile(requestsOf(scratch, name), "");
  await writeFile(script, fakeMetabase(routes, requestsOf(scratch, name)));
  return fakeJavaHome(scratch, name, `exec "${process.execPath}" "${script}"`);
}

// Each request the fake Metabase `name` got, as `METHOD /path`, in order.
export async function recorded(scratch: string, name: string): Promise<string[]> {
  const lines = (await readFile(requestsOf(scratch, name), "utf8"))
    .split("\n")
    .filter((line) => line !== "");
  return lines.map((line) => {
    const { method, path } = parseJson(line, RecordedRequest);
    return `${method} ${path}`;
  });
}

export function startedJvm(lines: readonly string[]): StartedJvm {
  for (const line of lines) {
    const match = STARTED_LINE.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      return { pid: Number(match[1]), runFolder: match[2] };
    }
  }
  throw new Error(`the run named no JVM:\n${lines.join("\n")}`);
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (isErrno(error, "ESRCH")) {
      return false;
    }
    throw error;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isFileNotFoundError(error)) {
      return false;
    }
    throw error;
  }
}

// What the JVM the lines name left behind, once it is gone or the wait runs out.
export async function left(lines: readonly string[]): Promise<Left> {
  const { pid, runFolder } = startedJvm(lines);
  return pollUntil(
    async () => ({ jvmAlive: isAlive(pid), runFolderLeft: await exists(runFolder) }),
    (state) => !state.jvmAlive && !state.runFolderLeft,
    { intervalMs: GONE_POLL_MS, timeoutMs: GONE_WITHIN_MS },
  );
}
