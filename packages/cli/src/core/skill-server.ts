import { createClient } from "@metabase/client/client";
import { ConfigError, errorMessage, isNonInterruptFailure } from "@metabase/client/errors";
import { probeServer } from "@metabase/client/version/probe";
import { createServerProfile, type ServerProfile } from "@metabase/client/version/profile";

import { interruptSignal } from "../runtime/interrupt";
import { type CachedServerProfile, readCachedServerProfile } from "./auth/cached-server";
import { NotAuthenticatedError, type ResolvedConfig } from "./config";
import { ENV_API_KEY, ENV_URL } from "./env";
import { USER_AGENT } from "./user-agent";

type CachedServer = Extract<CachedServerProfile, { kind: "found" }>;

interface ProbedServer {
  kind: "probed";
  profile: ServerProfile;
}

// No server to filter by, with the reason a notice gives.
interface UnreadServer {
  kind: "unread";
  reason: string;
}

export type SkillServer = CachedServer | ProbedServer | UnreadServer;

// The server the skills are filtered by: the profile's cached probe, read without a request, else
// the server the command would connect to, probed now as a login probes it. Reading skills needs no
// server, so a connection that cannot be resolved or probed leaves them unfiltered, never failed.
export async function readSkillServer(
  profileName: string,
  connection: () => Promise<ResolvedConfig>,
): Promise<SkillServer> {
  let config: ResolvedConfig;
  try {
    const cached = await readCachedServerProfile(profileName);
    if (cached.kind === "found") {
      return cached;
    }
    config = await connection();
  } catch (error) {
    if (error instanceof NotAuthenticatedError) {
      return {
        kind: "unread",
        reason: `profile "${profileName}" has no usable login and ${ENV_URL} with ${ENV_API_KEY} is not set (run \`mb auth login\`, or set both).`,
      };
    }
    if (error instanceof ConfigError) {
      return { kind: "unread", reason: error.message };
    }
    throw error;
  }
  const client = createClient(
    { url: config.url, credential: config.credential },
    { userAgent: USER_AGENT, signal: interruptSignal },
  );
  try {
    return { kind: "probed", profile: createServerProfile(await probeServer(client)) };
  } catch (error) {
    if (!isNonInterruptFailure(error)) {
      throw error;
    }
    return {
      kind: "unread",
      reason: `${config.url} did not answer the probe: ${errorMessage(error)}`,
    };
  }
}

export function skillProfile(server: SkillServer | null): ServerProfile | null {
  return server === null || server.kind === "unread" ? null : server.profile;
}
