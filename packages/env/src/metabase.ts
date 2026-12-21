import { randomBytes } from "node:crypto";

import {
  createClient,
  isSyncTaskTerminal,
  type MetabaseClient,
  type SyncTask,
  NetworkError,
  pollUntil,
  TimeoutError,
  type TransportCredential,
} from "@metabase/client";

import packageJson from "../package.json" with { type: "json" };

import { MS_PER_SECOND } from "./args";
import type { Connection } from "./connection";
import { boundPort, CONTENT_BRANCH, LOOPBACK, READ_ONLY } from "./jvm-config";
import type { Jvm } from "./runtime/jvm";
import { describeExit, inStage, StageError } from "./stage";

const USER_AGENT = `metabase-env/${packageJson.version}`;
const POLL_INTERVAL_MS = 500;
// One health request may stall while the JVM boots; it is asked again, until --boot-timeout.
const HEALTH_REQUEST_TIMEOUT_MS = 2_000;
const IMPORT_TIMEOUT_MS = 10 * 60_000;
const HEALTHY = "ok";
const ADMIN_EMAIL = "mb-env@localhost.localdomain";
// 64 hex digits: the server's default password rules want a digit, which this lacks with odds of
// about 1 in 10^27.
const ADMIN_PASSWORD_BYTES = 32;
const SITE_NAME = "mb-env";
const API_KEY_NAME = "mb-env";
const ADMIN_GROUP = "admin";
const IMPORT_SUCCEEDED = "successful";
const TRANSFORMS_SETTING = "remote-sync-transforms";
const SYNC_COMPLETE = "complete";
const SYNC_ABORTED = "aborted";

interface SetUp {
  admin: MetabaseClient;
  apiKey: string;
}

function clientFor(
  url: string,
  credential: TransportCredential,
  signal: AbortSignal,
): MetabaseClient {
  return createClient({ url, credential }, { userAgent: USER_AGENT, signal });
}

// The JVM's URL once it answers healthy: first its port, from the line its log names it in, then
// its health. The wait ends as soon as the JVM exits, and any other failure is the boot's.
export async function waitHealthy(
  jvm: Jvm,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<string> {
  return inStage("metabase", "the health check failed", signal, () =>
    healthyUrl(jvm, timeoutMs, signal),
  );
}

async function healthyUrl(jvm: Jvm, timeoutMs: number, signal: AbortSignal): Promise<string> {
  let url: string | null = null;
  try {
    await pollUntil(
      async (polling) => {
        const exit = jvm.exit();
        if (exit !== null) {
          throw new StageError("metabase", `Metabase ${describeExit(exit)} before it was healthy`);
        }
        if (url === null) {
          const port = boundPort(await jvm.readLog());
          if (port === null) {
            return null;
          }
          url = `http://${LOOPBACK}:${String(port)}`;
        }
        return healthStatus(clientFor(url, { kind: "anonymous" }, polling), polling);
      },
      (status) => status === HEALTHY,
      { intervalMs: POLL_INTERVAL_MS, timeoutMs, signal },
    );
  } catch (error) {
    // The wait's own deadline: one slow request is answered in `healthStatus`.
    if (error instanceof TimeoutError && error.developerDetail.kind === "polling") {
      throw new StageError(
        "metabase",
        `Metabase was not healthy within ${String(timeoutMs / MS_PER_SECOND)}s`,
        { cause: error },
      );
    }
    throw error;
  }
  if (url === null) {
    throw new StageError("metabase", "Metabase's log never named the port it bound");
  }
  return url;
}

// A server not yet accepting connections, or too busy booting to answer one request in time, has
// no status to report yet; the wait's deadline decides when to give up.
async function healthStatus(client: MetabaseClient, signal: AbortSignal): Promise<string | null> {
  try {
    return (await client.health.get({ signal, timeoutMs: HEALTH_REQUEST_TIMEOUT_MS })).status;
  } catch (error) {
    if (error instanceof NetworkError || isHttpTimeout(error)) {
      return null;
    }
    throw error;
  }
}

// One request that ran out of time, as against the whole wait's deadline.
function isHttpTimeout(error: unknown): boolean {
  return error instanceof TimeoutError && error.developerDetail.kind === "http";
}

// `/api/health` answering ok proves nothing about who answers. Before any credential goes out, the
// server must report the instance id only the JVM mb-env started got, on its stdin; the API cannot
// change it, and an anonymous caller can read it before setup.
export async function proveOwnership(
  url: string,
  instanceId: string,
  signal: AbortSignal,
): Promise<void> {
  await inStage("metabase", `the server at ${url} failed the port proof`, signal, async () => {
    const settings = await clientFor(url, { kind: "anonymous" }, signal).session.settings();
    if (settings["analytics-uuid"] !== instanceId) {
      throw new StageError(
        "metabase",
        `the server at ${url} is not the Metabase mb-env started: it reports another instance id`,
      );
    }
  });
}

// The first admin, through the setup token, whose password nobody keeps, and an admin API key for
// `<command>`.
export async function setUp(url: string, signal: AbortSignal): Promise<SetUp> {
  return inStage("setup", "setup failed", signal, async () => {
    const anonymous = clientFor(url, { kind: "anonymous" }, signal);
    const { "setup-token": token } = await anonymous.session.settings();
    if (token === null) {
      throw new StageError("setup", "Metabase has no setup token, so it was set up already");
    }
    const session = await anonymous.setup.create({
      token,
      user: { email: ADMIN_EMAIL, password: randomBytes(ADMIN_PASSWORD_BYTES).toString("hex") },
      prefs: { site_name: SITE_NAME },
    });
    const admin = clientFor(url, { kind: "session", sessionId: session.id }, signal);
    const { data: groups } = await admin.group.list();
    const administrators = groups.find((group) => group.magic_group_type === ADMIN_GROUP);
    if (administrators === undefined) {
      throw new StageError("setup", "Metabase lists no Administrators group");
    }
    const key = await admin.apiKey.create({ name: API_KEY_NAME, group_id: administrators.id });
    return { admin, apiKey: key.unmasked_key };
  });
}

// How long a database's first sync may take as a whole, and each read of its progress.
export interface SyncWait {
  intervalMs: number;
  timeoutMs: number;
  requestTimeoutMs: number;
  signal: AbortSignal;
}

export const SYNC_SCHEDULE: Omit<SyncWait, "signal"> = {
  intervalMs: POLL_INTERVAL_MS,
  timeoutMs: 10 * 60_000,
  requestTimeoutMs: 30_000,
};

// One database, connected and synced, so content that names its tables finds them. The server
// tests a connection before it saves it. The client masks the password its details send before an
// error reaches the run's redactor, so it is handed every secret, the URL that holds the password
// included, to mask each whole.
export async function connectDatabase(
  admin: MetabaseClient,
  { input, secrets }: Connection,
  wait: SyncWait,
): Promise<void> {
  await inStage("setup", `could not connect ${input.name}`, wait.signal, async () => {
    const { id } = await admin.database.create(input, { signal: wait.signal, secrets });
    await waitSynced(admin, id, input.name, wait);
  });
}

async function waitSynced(
  admin: MetabaseClient,
  id: number,
  name: string,
  { intervalMs, timeoutMs, requestTimeoutMs, signal }: SyncWait,
): Promise<void> {
  let status: string | null;
  try {
    status = await pollUntil(
      async (polling) =>
        (await admin.database.get(id, {}, { signal: polling, timeoutMs: requestTimeoutMs }))
          .initial_sync_status ?? null,
      (current) => current === SYNC_COMPLETE || current === SYNC_ABORTED,
      { intervalMs, timeoutMs, signal },
    );
  } catch (error) {
    // Only the whole wait running out is the sync's slowness; one read that timed out says so itself.
    if (error instanceof TimeoutError && error.developerDetail.kind === "polling") {
      throw new StageError(
        "setup",
        `${name} did not finish its first sync within ${String(timeoutMs / MS_PER_SECOND)}s`,
        { cause: error },
      );
    }
    throw error;
  }
  if (status !== SYNC_COMPLETE) {
    throw new StageError("setup", `${name}'s first sync ended ${String(status)}`);
  }
}

// Imports the branch's tip, which must be `commit`, after checking that remote sync reads back as
// configured: Metabase drops a setting it does not know without an error. A server with
// `remoteSyncTransformsSetting` imports transforms only with that setting on.
export async function importCommit(
  admin: MetabaseClient,
  commit: string,
  signal: AbortSignal,
): Promise<void> {
  await inStage("import", "import failed", signal, async () => {
    const remote = await admin.gitSync.remote();
    if (!remote.configured || remote.sync_type !== READ_ONLY || remote.branch !== CONTENT_BRANCH) {
      throw new StageError(
        "import",
        `remote sync reads back as ${JSON.stringify(remote)}, not ${READ_ONLY} on branch ${CONTENT_BRANCH}`,
      );
    }
    const { features } = await admin.server();
    if (features.remoteSyncTransformsSetting) {
      // The session properties carry a setting's effective value; `/api/setting` answers null for
      // one a system property sets.
      const transforms = (await admin.session.properties())[TRANSFORMS_SETTING];
      if (transforms !== true) {
        throw new StageError(
          "import",
          `${TRANSFORMS_SETTING} reads back as ${JSON.stringify(transforms)}, not true, so no transform would import`,
        );
      }
    }
    await waitForIdleRemoteSync(admin, { ...SYNC_SCHEDULE, signal });
    const { final, message } = await admin.gitSync.import({
      force: true,
      wait: { intervalMs: POLL_INTERVAL_MS, timeoutMs: IMPORT_TIMEOUT_MS, signal },
    });
    const noImport = new StageError(
      "import",
      `Metabase started no import: ${message ?? "it gave no reason"}`,
    );
    if (final === null) {
      throw noImport;
    }
    const task = final ?? (await alreadyImported(admin, commit, signal));
    if (task === null) {
      throw noImport;
    }
    if (task.status !== IMPORT_SUCCEEDED) {
      throw new StageError(
        "import",
        `the import ended ${task.status}: ${task.error_message ?? "Metabase gave no reason"}`,
      );
    }
    if (task.version !== commit) {
      throw new StageError(
        "import",
        `Metabase imported ${task.version ?? "no commit"}, not ${commit}`,
      );
    }
  });
}

// A Metabase already at the branch's tip starts no import; its last task, when it imported
// `commit` successfully, says the content is there.
async function alreadyImported(
  admin: MetabaseClient,
  commit: string,
  signal: AbortSignal,
): Promise<SyncTask | null> {
  const latest = await admin.gitSync.currentTask({ signal });
  return latest !== null && latest.status === IMPORT_SUCCEEDED && latest.version === commit
    ? latest
    : null;
}

// Until Metabase runs no sync task. 1.64 and 1.65 import the tracked branch as they boot, and while
// that import runs a server refuses another with 400 "Remote sync in progress".
export async function waitForIdleRemoteSync(
  admin: MetabaseClient,
  { intervalMs, timeoutMs, requestTimeoutMs, signal }: SyncWait,
): Promise<void> {
  await inStage("import", "waiting for Metabase's own sync task failed", signal, async () => {
    try {
      await pollUntil(
        (polling) => admin.gitSync.currentTask({ signal: polling, timeoutMs: requestTimeoutMs }),
        (task) => task === null || isSyncTaskTerminal(task.status),
        { intervalMs, timeoutMs, signal },
      );
    } catch (error) {
      // The wait's own deadline, not one request's.
      if (error instanceof TimeoutError && error.developerDetail.kind === "polling") {
        throw new StageError(
          "import",
          `Metabase's own sync task still ran after ${String(timeoutMs / MS_PER_SECOND)}s`,
          { cause: error },
        );
      }
      throw error;
    }
  });
}
