import { randomBytes } from "node:crypto";

import {
  createClient,
  errorMessage,
  type MetabaseClient,
  NetworkError,
  pollUntil,
} from "@metabase/client";

import { type Stage, StageError } from "./stage";

const USER_AGENT = "mb-env";
const HEALTH_POLL_MS = 1_000;
const IMPORT_POLL_MS = 1_000;
const IMPORT_TIMEOUT_MS = 10 * 60_000;
const ADMIN_EMAIL = "mb-env@example.com";
const PASSWORD_BYTES = 32;
const SYNC_TYPE = "read-only";

export interface SetUp {
  admin: MetabaseClient;
  apiKey: string;
}

// Answers once `/api/health` says ok; the poll's own errors (its timeout, the signal) reach the
// caller, who knows why the wait ended.
export async function waitHealthy(
  url: string,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<void> {
  const client = createClient(
    { url, credential: { kind: "anonymous" } },
    { userAgent: USER_AGENT },
  );
  await pollUntil(
    async (pollSignal) => {
      try {
        return (await client.health.get({ signal: pollSignal })).status;
      } catch (error) {
        // Nothing listens on the port until Jetty starts.
        if (error instanceof NetworkError) {
          return null;
        }
        throw error;
      }
    },
    (status) => status === "ok",
    { intervalMs: HEALTH_POLL_MS, timeoutMs, signal },
  );
}

// The first admin, through the setup token, and an admin API key for `<command>`.
export async function setUp(url: string, signal: AbortSignal): Promise<SetUp> {
  return inStage("databases", "setup failed", signal, async () => {
    const anonymous = createClient(
      { url, credential: { kind: "anonymous" } },
      { userAgent: USER_AGENT, signal },
    );
    const token = (await anonymous.session.settings())["setup-token"];
    if (token === null) {
      throw new StageError("databases", "Metabase has no setup token, so it was set up already");
    }
    const session = await anonymous.setup.create({
      token,
      user: {
        email: ADMIN_EMAIL,
        password: randomBytes(PASSWORD_BYTES).toString("hex"),
        first_name: "mb-env",
      },
      prefs: { site_name: "mb-env" },
    });
    const admin = createClient(
      { url, credential: { kind: "session", sessionId: session.id } },
      { userAgent: USER_AGENT, signal },
    );
    const groups = await admin.group.list();
    const administrators = groups.data.find((group) => group.magic_group_type === "admin");
    if (administrators === undefined) {
      throw new StageError("databases", "Metabase lists no Administrators group");
    }
    const key = await admin.apiKey.create({ name: "mb-env", group_id: administrators.id });
    return { admin, apiKey: key.unmasked_key };
  });
}

// Imports the branch's tip, which must be `commit`, after checking that remote sync reads back as
// configured: Metabase drops a setting it does not know without an error.
export async function importCommit(
  admin: MetabaseClient,
  branch: string,
  commit: string,
  signal: AbortSignal,
): Promise<void> {
  await inStage("import", "import failed", signal, async () => {
    const remote = await admin.gitSync.remote();
    if (!remote.configured || remote.sync_type !== SYNC_TYPE || remote.branch !== branch) {
      throw new StageError(
        "import",
        `remote sync reads back as ${JSON.stringify(remote)}, not ${SYNC_TYPE} on branch ${branch}`,
      );
    }
    const started = await admin.gitSync.import({
      force: true,
      wait: { intervalMs: IMPORT_POLL_MS, timeoutMs: IMPORT_TIMEOUT_MS, signal },
    });
    const task = started.final;
    if (task === undefined || task === null) {
      throw new StageError(
        "import",
        `Metabase started no import: ${started.message ?? "it gave no reason"}`,
      );
    }
    if (task.status !== "successful") {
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

// An unexpected failure inside a stage is that stage's; an interrupt stays an interrupt.
async function inStage<T>(
  stage: Stage,
  what: string,
  signal: AbortSignal,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StageError || signal.aborted) {
      throw error;
    }
    throw new StageError(stage, `${what}: ${errorMessage(error)}`);
  }
}
