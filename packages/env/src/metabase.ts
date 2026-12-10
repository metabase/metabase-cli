import { randomBytes } from "node:crypto";

import { createClient, type MetabaseClient, type TransportCredential } from "@metabase/client";
import { NetworkError, TimeoutError } from "@metabase/client/errors";
import { pollWithin, startDeadline } from "@metabase/client/poll";

import packageJson from "../package.json" with { type: "json" };

import { EXIT, StageError } from "./exit";
import { CONTENT_BRANCH, boundPort } from "./jvm-config";
import { describeExit } from "./runtime/command";
import { type Jvm, readLog } from "./runtime/jvm";

const USER_AGENT = `metabase-env/${packageJson.version}`;
const POLL_INTERVAL_MS = 500;
const HEALTHY = "ok";
const ADMIN_EMAIL = "mb-env@localhost.localdomain";
// 32 hex digits: the server's default password rules want a digit, which this lacks with odds
// of about 1 in 10^14.
const ADMIN_PASSWORD_BYTES = 16;
const SITE_NAME = "mb-env";
const API_KEY_NAME = "mb-env";
const ADMIN_GROUP = "admin";
const READ_ONLY = "read-only";
const IMPORT_SUCCEEDED = "successful";

function clientFor(
  url: string,
  credential: TransportCredential,
  signal: AbortSignal,
): MetabaseClient {
  return createClient({ url, credential }, { userAgent: USER_AGENT, signal });
}

// The URL of the JVM once it answers healthy: first its port, from the line its log names it in,
// then its health. Either wait ends as soon as the JVM exits.
export async function waitUntilHealthy(
  jvm: Jvm,
  timeoutMs: number,
  signal: AbortSignal,
): Promise<string> {
  const deadline = startDeadline({ timeoutMs });
  const schedule = { intervalMs: POLL_INTERVAL_MS, signal };
  try {
    const port = await pollWithin(
      deadline,
      async () => {
        failIfExited(jvm);
        return boundPort(await readLog(jvm));
      },
      (found) => found !== null,
      schedule,
    );
    if (port === null) {
      throw new StageError(EXIT.metabase, "Metabase's log never named the port it bound");
    }
    const url = `http://127.0.0.1:${String(port)}`;
    const anonymous = clientFor(url, { kind: "anonymous" }, signal);
    await pollWithin(
      deadline,
      async (polling) => {
        failIfExited(jvm);
        return healthStatus(anonymous, polling);
      },
      (status) => status === HEALTHY,
      schedule,
    );
    return url;
  } catch (error) {
    if (error instanceof TimeoutError) {
      throw new StageError(
        EXIT.metabase,
        `Metabase was not healthy within ${String(timeoutMs / 1_000)}s`,
        { cause: error },
      );
    }
    throw error;
  }
}

function failIfExited(jvm: Jvm): void {
  const exit = jvm.exit();
  if (exit !== null) {
    throw new StageError(EXIT.metabase, `Metabase ${describeExit(exit)} before it was healthy`);
  }
}

// A server not yet accepting connections has no status to report.
async function healthStatus(client: MetabaseClient, signal: AbortSignal): Promise<string | null> {
  try {
    return (await client.health.get({ signal })).status;
  } catch (error) {
    if (error instanceof NetworkError) {
      return null;
    }
    throw error;
  }
}

export interface SetUpMetabase {
  admin: MetabaseClient;
  apiKey: string;
}

// Completes setup with an admin whose password nobody keeps, then mints the admin API key that
// `<command>` gets.
export async function setUp(url: string, signal: AbortSignal): Promise<SetUpMetabase> {
  const anonymous = clientFor(url, { kind: "anonymous" }, signal);
  const { "setup-token": token } = await anonymous.session.settings();
  if (token === null) {
    throw new StageError(EXIT.setup, "Metabase was set up before mb-env reached it");
  }
  const session = await anonymous.setup.create({
    token,
    user: { email: ADMIN_EMAIL, password: randomBytes(ADMIN_PASSWORD_BYTES).toString("hex") },
    prefs: { site_name: SITE_NAME },
  });
  const admin = clientFor(url, { kind: "session", sessionId: session.id }, signal);
  const { data: groups } = await admin.group.list();
  const adminGroup = groups.find((group) => group.magic_group_type === ADMIN_GROUP);
  if (adminGroup === undefined) {
    throw new StageError(EXIT.setup, "Metabase lists no Administrators group");
  }
  const key = await admin.apiKey.create({ name: API_KEY_NAME, group_id: adminGroup.id });
  return { admin, apiKey: key.unmasked_key };
}

// A setting Metabase does not know is dropped without an error, so the remote sync settings the
// JVM booted with are read back before the import trusts them.
export async function importContent(admin: MetabaseClient): Promise<void> {
  const remote = await admin.gitSync.remote();
  if (!remote.configured || remote.sync_type !== READ_ONLY || remote.branch !== CONTENT_BRANCH) {
    throw new StageError(
      EXIT.import,
      `remote sync reads back as ${JSON.stringify(remote)}, not ${READ_ONLY} on ${CONTENT_BRANCH}`,
    );
  }
  const { final } = await admin.gitSync.import({
    force: true,
    wait: { intervalMs: POLL_INTERVAL_MS },
  });
  if (final === undefined || final === null) {
    throw new StageError(EXIT.import, "Metabase reported no import task to wait for");
  }
  if (final.status !== IMPORT_SUCCEEDED) {
    const reason =
      final.error_message === undefined || final.error_message === null
        ? ""
        : `: ${final.error_message}`;
    throw new StageError(EXIT.import, `the import ended ${final.status}${reason}`);
  }
}
