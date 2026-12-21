import { createClient } from "@metabase/client/client";
import { errorMessage } from "@metabase/client/errors";
import { displayUrl, normalizeUrl } from "@metabase/client/url";
import { probeServer } from "@metabase/client/version/probe";
import { createServerProfile, type ServerProfile } from "@metabase/client/version/profile";

import { interruptSignal } from "../runtime/interrupt";
import { type CachedServerProfile, readCachedServerProfile } from "./auth/cached-server";
import { readProfileRecord } from "./auth/storage";
import { readEnvCredentials } from "./config";
import { ENV_URL } from "./env";
import { USER_AGENT } from "./user-agent";

type CachedServer = Extract<CachedServerProfile, { kind: "found" }>;

// The URL parser ends a URL's authority at the first `/`, `?`, `#` or `\`.
const AUTHORITY_END = /[/?#\\]/;

interface ProbedServer {
  kind: "probed";
  profile: ServerProfile;
}

interface UnreadServer {
  kind: "unread";
  reason: string;
}

export type SkillServer = CachedServer | ProbedServer | UnreadServer;

// The URL the command would connect to, and where it came from, which a reason names so the
// reader knows what to fix.
interface ProbeTarget {
  url: string;
  source: string;
}

function unread(reason: string): UnreadServer {
  return { kind: "unread", reason };
}

// The server the skills are filtered by: the profile's cached probe, read without a request, else
// the server the command would connect to, probed with no credential. Metabase answers its version
// and token features to anyone, so the probe carries no key or token to a host that MB_URL or a
// redirect names, refreshes no login, and writes nothing. Reading skills needs no server, so every
// failure but an interrupt leaves them unfiltered, with the reason.
export async function readSkillServer(profileName: string): Promise<SkillServer> {
  try {
    const cached = await readCachedServerProfile(profileName);
    if (cached.kind === "found") {
      return cached;
    }
    const target = await probeTarget(profileName);
    if (target === null) {
      return unread(
        `profile "${profileName}" does not exist and ${ENV_URL} is not set (run \`mb auth login\`, or set ${ENV_URL}).`,
      );
    }
    return await probeWithoutCredential(target);
  } catch (error) {
    if (interruptSignal.aborted) {
      throw error;
    }
    return unread(errorMessage(error));
  }
}

async function probeTarget(profileName: string): Promise<ProbeTarget | null> {
  const envUrl = readEnvCredentials().url;
  if (envUrl !== null) {
    return { url: envUrl, source: ENV_URL };
  }
  const record = await readProfileRecord(profileName);
  return record === null ? null : { url: record.url, source: `profile "${profileName}"'s URL` };
}

async function probeWithoutCredential(target: ProbeTarget): Promise<SkillServer> {
  const url = probeUrl(target);
  if (typeof url !== "string") {
    return url;
  }
  const client = createClient(
    { url, credential: { kind: "anonymous" } },
    { userAgent: USER_AGENT, signal: interruptSignal },
  );
  try {
    return { kind: "probed", profile: createServerProfile(await probeServer(client)) };
  } catch (error) {
    if (interruptSignal.aborted) {
      throw error;
    }
    return unread(`${url} did not answer the probe: ${errorMessage(error)}`);
  }
}

// The URL without its userinfo, which is a password and which fetch refuses to send, or why there is
// none. A reason never quotes the URL as given. A password holding an unencoded `/`, `?` or `#` ends
// the host early and leaves the rest of itself, and an `@`, in the path, query or fragment, which
// `displayUrl` would keep, so a URL with an `@` past its host is refused rather than guessed at.
function probeUrl(target: ProbeTarget): string | UnreadServer {
  const invalid = `${target.source} is not a valid URL`;
  try {
    const normalized = normalizeUrl(target.url);
    const authorityStart = normalized.indexOf("//") + 2;
    const authorityLength = normalized.slice(authorityStart).search(AUTHORITY_END);
    const authorityEnd =
      authorityLength === -1 ? normalized.length : authorityStart + authorityLength;
    if (normalized.lastIndexOf("@") > authorityEnd) {
      return unread(
        `${invalid}: an \`@\` follows its host, as when a password holds an unencoded \`/\`, \`?\` or \`#\`.`,
      );
    }
    return displayUrl(normalized);
  } catch (error) {
    return unread(`${invalid}: ${errorMessage(error)}`);
  }
}

export function skillProfile(server: SkillServer | null): ServerProfile | null {
  return server === null || server.kind === "unread" ? null : server.profile;
}
