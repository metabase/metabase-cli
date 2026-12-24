import {
  assertCredentialHeaderSafe,
  type Credential,
  type CredentialRefresher,
} from "@metabase/client/auth/credential";
import { createClient, type MetabaseClient } from "@metabase/client/client";
import {
  ConfigError,
  errorMessage,
  MetabaseError,
  NetworkError,
  TimeoutError,
  toMetabaseError,
} from "@metabase/client/errors";
import { HttpError } from "@metabase/client/http/errors";
import type { WorktreeChoice } from "@metabase/client/http/transport";
import { probeServer, type ServerInfo } from "@metabase/client/version/probe";
import type { ServerProfile } from "@metabase/client/version/profile";

import type { ErrorCode } from "../../runtime/coded-config-error";
import { errorCodeFor } from "../error-code";
import { USER_AGENT } from "../user-agent";
import { type ProbedUser, type ProfileFailureKind } from "./profile-record";

const VERIFY_TIMEOUT_MS = 15_000;

export type VerifyWhich = "user" | "server";

interface VerifySuccess {
  ok: true;
  user: ProbedUser;
  server: ServerInfo;
}

export interface VerifyFailure {
  ok: false;
  which: VerifyWhich;
  kind: ProfileFailureKind;
  // What the rest of the CLI calls the same error; `kind` is the coarser record a profile keeps.
  code: ErrorCode;
  status?: number;
  // The request that failed. A proxy or gateway in front of Metabase typically blocks one route
  // rather than the host, and neither a server's own message nor a transport failure names it.
  // Absent only for a failure raised before a request was made.
  endpoint?: string;
  message: string;
  // What the client refused to send, for a failure raised before any request was made.
  unsent?: "credential";
  // What the properties read answered when only the user read failed, or `null`.
  server: ServerInfo | null;
}

export type Verification = VerifySuccess | VerifyFailure;

interface VerifyOptions {
  refresh?: CredentialRefresher;
  signal?: AbortSignal;
}

// A client's probe names its worktree too, so a caller that names one hands in the server it probed
// without one, and the client asks for nothing but the call it is given.
interface HooklessOptions extends VerifyOptions {
  worktree?: WorktreeChoice;
  trustedServer?: ServerProfile;
}

// A client with none of a command's hooks: it saves no probe to a profile and prints no notice. The
// refresher it is handed still saves the OAuth tokens it rotates.
export function hooklessClient(
  url: string,
  credential: Credential,
  options: HooklessOptions = {},
): MetabaseClient {
  const { refresh, signal, worktree, trustedServer } = options;
  return createClient(
    { url, credential },
    {
      userAgent: USER_AGENT,
      ...(refresh !== undefined && { refreshCredential: refresh }),
      ...(signal !== undefined && { signal }),
      ...(worktree !== undefined && { worktree }),
      ...(trustedServer !== undefined && { trustedServer }),
    },
  );
}

export async function verifyAndProbe(
  url: string,
  credential: Credential,
  options: VerifyOptions = {},
): Promise<Verification> {
  // A credential that cannot travel in a header fails before any request, as the credential's own
  // fault: the user read's, the one that checks the credential, with no endpoint. A new login is the
  // remedy, as for a credential Metabase refuses.
  try {
    assertCredentialHeaderSafe(credential);
  } catch (error) {
    if (error instanceof ConfigError) {
      return {
        ok: false,
        which: "user",
        kind: "auth",
        code: errorCodeFor(error),
        message: error.userMessage,
        unsent: "credential",
        server: null,
      };
    }
    throw error;
  }
  let mb: MetabaseClient;
  try {
    mb = hooklessClient(url, credential, options);
  } catch (error) {
    // The client refuses a URL it cannot send before either read starts. No credential is at fault,
    // so it is no auth failure; it is charged to the user read, the first, with no endpoint.
    if (error instanceof ConfigError) {
      return failure(error, "user", null);
    }
    throw error;
  }
  // Concurrent by design: two simultaneous 401s share the transport's single-flight token refresh,
  // and serialising them would leave that path unexercised.
  const userPromise = mb.user.current({ timeoutMs: VERIFY_TIMEOUT_MS, retries: 0 });
  const serverPromise = probeServer(mb);
  const [userResult, serverResult] = await Promise.allSettled([userPromise, serverPromise]);

  if (userResult.status === "rejected") {
    const server = serverResult.status === "fulfilled" ? serverResult.value : null;
    return failure(userResult.reason, "user", server);
  }
  if (serverResult.status === "rejected") {
    return failure(serverResult.reason, "server", null);
  }

  const probed: ProbedUser = {
    id: userResult.value.id,
    name: userResult.value.common_name,
    isAdmin: userResult.value.is_superuser,
  };
  return { ok: true, user: probed, server: serverResult.value };
}

function failure(error: unknown, which: VerifyWhich, server: ServerInfo | null): VerifyFailure {
  const code = errorCodeFor(toMetabaseError(error));
  if (error instanceof HttpError) {
    // Only a 401 is a credential Metabase did not take; a 403 here comes from whatever answered
    // instead of Metabase, which serves every identified user their own record, so it is no refusal
    // of this user either.
    const kind = error.kind === "auth" ? "auth" : "server";
    const httpCode: ErrorCode = error.kind === "forbidden" ? "http.client-error" : code;
    return {
      ok: false,
      which,
      kind,
      code: httpCode,
      status: error.status,
      endpoint: error.developerDetail.url,
      message: error.userMessage,
      server,
    };
  }
  if (error instanceof NetworkError) {
    return {
      ok: false,
      which,
      kind: "network",
      code,
      endpoint: error.developerDetail.url,
      message: error.userMessage,
      server,
    };
  }
  if (error instanceof TimeoutError) {
    const detail = error.developerDetail;
    return {
      ok: false,
      which,
      kind: "network",
      code,
      ...(detail.kind === "http" && { endpoint: detail.url }),
      message: error.userMessage,
      server,
    };
  }
  if (error instanceof MetabaseError) {
    // A grant the server won't renew ends as this code, and a new login is its remedy too.
    const kind = code === "auth.not-logged-in" ? "auth" : "server";
    return { ok: false, which, kind, code, message: error.userMessage, server };
  }
  return { ok: false, which, kind: "server", code, message: errorMessage(error), server };
}
