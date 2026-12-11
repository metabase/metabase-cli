import { chmod, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isFileNotFoundError, parseJson, pollUntil } from "@metabase/client";
import { z } from "zod";

import { isErrno } from "../runtime/process";

export const STARTED_LINE = /Metabase is starting \(pid (\d+), run folder (.+)\)/;
const GONE_WITHIN_MS = 10_000;
const GONE_POLL_MS = 100;

// How the fake Metabase answers. It appends each request it receives to `requests`.
export interface FakeMetabase {
  requests: string;
  // Whether it reports the instance id mb-env gave the JVM, as the JVM mb-env started does.
  reportsOwnId: boolean;
  setUpAlready: boolean;
  // Whether it exits when setup is called, as a JVM that dies during setup would.
  diesOnSetup: boolean;
  // What it answers a database create with, as Metabase does a connection it cannot open.
  databaseRefusal: string;
}

// The JVM a run started, as its line names it.
export interface StartedJvm {
  pid: number;
  runFolder: string;
}

export interface Left {
  jvmAlive: boolean;
  runFolderLeft: boolean;
}

export interface FakeHome {
  home: string;
  requests: string;
}

export const RecordedRequest = z.object({ method: z.string(), path: z.string(), body: z.string() });
export type RecordedRequest = z.infer<typeof RecordedRequest>;

// An HTTP server that logs Jetty's line naming its port, answers health, the session properties,
// setup and the API key as Metabase does, and refuses every database.
function fakeMetabase(config: FakeMetabase): string {
  return `
import { appendFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
const config = ${JSON.stringify(config)};
const options = readFileSync("/dev/stdin", "utf8");
const instanceId = /-Dmb\\.analytics\\.uuid=([0-9a-f-]+)/.exec(options)?.[1] ?? null;
const answer = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};
const ROUTES = {
  "/api/health": () => [200, { status: "ok" }],
  "/api/session/properties": () => [200, {
    version: { tag: "v1.66.0" },
    "has-user-setup": config.setUpAlready,
    "setup-token": config.setUpAlready ? null : "setup-token",
    "analytics-uuid": config.reportsOwnId ? instanceId : "a-squatter",
    "mcp-enabled?": false,
    "ai-features-enabled?": false,
  }],
  "/api/setup": () => config.diesOnSetup ? process.exit(3) : [200, { id: "session" }],
  "/api/permissions/group": () => [200, [
    { id: 2, name: "Administrators", magic_group_type: "admin", member_count: 1 },
  ]],
  "/api/api-key": () => [200, {
    id: 1, name: "mb-env", masked_key: "mb_****", unmasked_key: "mb_fake",
    group: { id: 2, name: "Administrators" },
    created_at: "2026-12-10T00:00:00Z", updated_at: "2026-12-10T00:00:00Z",
  }],
  "/api/database": () => [400, { message: config.databaseRefusal }],
};
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    const path = request.url.split("?")[0];
    appendFileSync(config.requests, JSON.stringify({ method: request.method, path, body }) + "\\n");
    const route = ROUTES[path];
    if (route === undefined) {
      return answer(response, 404, {});
    }
    const [status, json] = route();
    answer(response, status, json);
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

// A fake `java` running the fake Metabase, and the file its requests go to.
export async function fakeMetabaseHome(
  scratch: string,
  name: string,
  behaviour: Omit<FakeMetabase, "requests">,
): Promise<FakeHome> {
  const requests = join(scratch, `${name}.requests`);
  const script = join(scratch, `${name}.mjs`);
  await writeFile(requests, "");
  await writeFile(script, fakeMetabase({ ...behaviour, requests }));
  return {
    home: await fakeJavaHome(scratch, name, `exec "${process.execPath}" "${script}"`),
    requests,
  };
}

export async function recorded(requests: string): Promise<RecordedRequest[]> {
  const lines = (await readFile(requests, "utf8")).split("\n").filter((line) => line !== "");
  return lines.map((line) => parseJson(line, RecordedRequest));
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
