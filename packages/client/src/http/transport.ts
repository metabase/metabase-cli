import { z, type ZodType } from "zod";

import { SessionProperties } from "../domain/session-properties";
import {
  ConfigError,
  errorMessage,
  isNonInterruptFailure,
  type MetabaseError,
  ResponseShapeError,
  TimeoutError,
} from "../errors";
import { JSON_CONTENT_TYPE, JsonText, parseJsonResult } from "../json";
import { isThenable } from "../predicates";
import {
  abortReason,
  combineAborts,
  type Deadline,
  startDeadline,
  throwIfAborted,
  untilAborted,
} from "../signal";
import { normalizeUrl, redactUrl, requestBase } from "../url";
import type { FeatureName } from "../version/features";
import { CapabilityError } from "../version/capability-error";
import {
  PROBE_PATH,
  probeBudget,
  type ProbeOptions,
  serverInfoFromProperties,
  type ServerInfo,
} from "../version/probe";
import { createServerProfile, type ServerProfile } from "../version/profile";
import { featureFailures, worktreeFailure } from "../version/requirement-check";

import {
  assertCredentialHeaderSafe,
  credentialAuthHeader,
  credentialSecrets,
  type CredentialRefresher,
  type TransportCredential,
} from "../auth/credential";

import { HttpError, isRetryableStatus, UNAUTHORIZED_STATUS } from "./errors";
import { guardIdle } from "./idle-stream";
import {
  buildNetworkError,
  isConnectionClosed,
  isTimeoutAbort,
  networkErrorKind,
} from "./network-error";
import { parseJsonResponse, type ResponseContext } from "./response-shape";
import { backoffDelay, DEFAULT_MAX_RETRIES, runWithRetries, type RetryOutcome } from "./retry";
import { bodySecrets, type RedactionContext } from "./sanitize";

export type HttpMethod = "GET" | "HEAD" | "OPTIONS" | "POST" | "PUT" | "PATCH" | "DELETE";
export type ExpectedContentType = "json" | "text" | "binary";

export const DEFAULT_METHOD: HttpMethod = "GET";

export const DEFAULT_TIMEOUT_MS = 30_000;
/** Node's fetch fails a request whose headers take longer than this, whatever its own deadline. */
export const NODE_HEADERS_TIMEOUT_MS = 300_000;
const OCTET_STREAM_CONTENT_TYPE = "application/octet-stream";
const TEXT_CONTENT_TYPE_PREFIX = "text/";
// An error body is read whole up to this size, because a JSON body's structured fields (field
// errors, the items a refusal names) are parsed from all of it and a cut body parses to nothing, and
// any body is cut to what the error keeps only after known secrets are redacted, so a secret
// straddling the cut leaves no prefix behind.
const ERROR_BODY_READ_BYTE_CAP = 8 * 1024 * 1024;

// The statuses a `Response` refuses to be built with a body for.
const NULL_BODY_STATUSES: ReadonlySet<number> = new Set([101, 103, 204, 205, 304]);
const IDEMPOTENT_METHODS: ReadonlySet<HttpMethod> = new Set(["GET", "HEAD", "OPTIONS"]);

export type QueryPrimitive = string | number | boolean;
export type QueryValue = QueryPrimitive | ReadonlyArray<QueryPrimitive> | undefined;

// What a caller may hand to a resource method. The wire shape — method, path, query, body, expected
// content type — is the resource method's own to decide, so none of it is reachable from here.
// `idempotent` is: only the caller knows whether the endpoint behind a write tolerates a resend.
export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  retries?: number;
  idempotent?: boolean;
  /**
   * Values the request sends that the server's answer must not quote back and that no key of its
   * JSON body names as a credential, such as a secret in the path or under a key like `value`.
   * Wherever the answer to this request is read into an error, each is masked as `[REDACTED]`
   * beside the credential and the string values the body sends under secret-looking keys, and for
   * this request only.
   */
  secrets?: readonly string[];
}

export interface TransportRequestOptions extends RequestOptions {
  method?: HttpMethod;
  query?: Record<string, QueryValue>;
  body?: unknown;
  expectContentType?: ExpectedContentType;
  // The request changes nothing on the server whatever its method, as a query Metabase serves over
  // POST does. It reaches a guard as `readOnly`; whether a failure is resent stays `idempotent`'s.
  readOnly?: boolean;
}

export interface Transport {
  requestParsed<T>(schema: ZodType<T>, path: string, opts?: TransportRequestOptions): Promise<T>;
  // The body as the text it arrived in, once `schema` accepts it, for a body that goes on to another
  // server: parsing would round a number that a JavaScript one cannot hold.
  requestJsonText(schema: ZodType, path: string, opts?: TransportRequestOptions): Promise<string>;
  requestRaw(path: string, opts?: TransportRequestOptions): Promise<Response>;
  // A response read whole within the request's timeout and retries, for a body that is not JSON.
  requestText(path: string, opts?: TransportRequestOptions): Promise<TextResponse>;
  requestStream(path: string, opts?: TransportRequestOptions): Promise<ReadableStream<Uint8Array>>;
  // The profile a read chooses its shape by: the profile in force, which is the newest probe answer
  // this client applied, else the one handed in, else one probed now. The newest probe started is
  // awaited while it is in flight, and its failure falls back to the profile in force by then, so a
  // read never fails on a probe it did not need. `signal` ends this caller's wait; the probe itself
  // is the client's and is cancelled only by the client's own signal, so a later call still finds
  // it settled.
  server(options?: WaitOptions): Promise<ServerProfile>;
  // A profile this client probed itself, or one handed in as `trustedServer`, never a `server`
  // handed in, for a verdict the server cannot give: a profile cached before an upgrade or a license
  // change would refuse what the server allows. Every caller shares the newest probe started, in
  // flight or settled. When it fails short of an interrupt, the newest answer this client applied
  // stands in for it, or else the failure does; a call finding no probe and no answer starts one.
  verifiedServer(options?: WaitOptions): Promise<ServerProfile>;
  // The session properties read afresh, as a probe `server` and `verifiedServer` then share, and
  // handed to this caller alone through `reader`, so a resource needing a setting they carry pays
  // one request for both. The shared probe parses only what every caller needs, so a reader that
  // rejects the answer fails this call with the `ResponseShapeError` a read of its own would raise
  // and no other. The read runs on the probe's own budget, its timeout and no retries, unless the
  // caller sets `timeoutMs` or `retries`; `signal` ends only this caller's wait, because the profile
  // the read settles is the client's.
  probe<T extends SessionProperties>(reader: ZodType<T>, options?: ProbeReadOptions): Promise<T>;
  // Refuses with `CapabilityError`, through `refuseBeforeSending`, for features a method needs only
  // because of the parameters it was handed, where a server without them would drop the parameter
  // and answer as if it had never been sent. Judged against `preflightServer`, never a cached
  // profile: a cache that outlived a license would pass a parameter the server now drops, which is
  // the silent answer this check exists to prevent. An empty list resolves without consulting the
  // server.
  requireFeatures(features: readonly FeatureName[], options?: WaitOptions): Promise<void>;
  // The profile a refusal before the wire judges by: `verifiedServer`, unless it fails short of an
  // interrupt while the caller skips such refusals (`onPreflightSkipped`). Then the caller is told
  // the check could not run and this answers null, so the call goes on unchecked; an interrupt
  // still ends it, and without the hook the failure does. A probe the client's guard refused is
  // no such failure: what the guard threw reaches the caller as thrown.
  preflightServer(options?: WaitOptions): Promise<ServerProfile | null>;
  // Throws `refusal`, made before the wire because the feature rules say the server would answer
  // the call wrongly without a word, unless the caller set `onPreflightSkipped`: then the refusal
  // is handed there and this returns, so the call goes on and the server answers it. Every refusal
  // judged by the rules rather than by the server's own state comes through here or through
  // `preflightServer`, which share the one decision whether the caller skips them.
  refuseBeforeSending(refusal: CapabilityError): void;
  // Whether `error` is what a guard threw to refuse a request, which is the caller's refusal and
  // never the server out of reach.
  refusedByGuard(error: unknown): boolean;
  // Resolves once no probe this client started is in flight, whatever each answered, and starts
  // none, so a caller about to exit has seen every answer `onServerProbed` will be handed. Each
  // probe is bounded by its own timeout and the client's signal, and so is the wait.
  probesSettled(): Promise<void>;
  // A transport sharing this one's credential, its refresh, and its server profile and probes,
  // whose requests carry their own user agent, end with its signal as well as this one's, and pass
  // its guard after this one's. A probe is the shared client's and runs as the transport made by
  // `createTransport`, so a profile one transport settles is every derived one's.
  with(options: DerivedTransportOptions): Transport;
  // What ends this client's work: a wait a resource runs on a call's behalf ends with it, as every
  // request does.
  readonly signal: AbortSignal | undefined;
  readonly worktree: WorktreeChoice | null;
}

export type WaitOptions = Pick<RequestOptions, "signal">;

// A request a guard is shown before it is sent: its method, the path it goes to below the
// server's URL, with dot segments resolved and without the query string, and whether it changes
// nothing on the server: a GET, HEAD or OPTIONS, or a request its resource method declares a read.
export interface GuardedRequest {
  method: HttpMethod;
  path: string;
  readOnly: boolean;
}

// Both answer `undefined`, not `void`, so an async function, whose promise nobody awaits, fails to
// compile: a guard's rejection would refuse nothing, and an observer's would go unhandled.
export type RequestGuard = (request: GuardedRequest) => undefined;

export type ErrorObserver = (error: unknown) => undefined;
export type ProbeReadOptions = Pick<RequestOptions, "signal" | "timeoutMs" | "retries">;

// A check before the wire the caller skipped: one that would have refused, with the error it would
// have thrown, or one that could not run because the profile it judges by could not be had.
export interface PreflightRefused {
  kind: "refused";
  refusal: CapabilityError;
}

export interface PreflightUnverified {
  kind: "unverified";
  failure: MetabaseError;
}

export type SkippedPreflight = PreflightRefused | PreflightUnverified;

// A JSON body read off the wire and not yet parsed, with what a shape error in it names.
interface JsonRead {
  text: string;
  context: ResponseContext;
}

// The server a shape error names: its version tag and where that version sits in the known range.
type ServerNaming = Pick<ResponseContext, "getServerTag" | "serverSkew">;

// One probe's answer: the properties every caller needs, the profile they describe, and the body
// they came from, which a caller wanting a setting they carry parses again with its own reader.
interface Probed {
  properties: SessionProperties;
  profile: ServerProfile;
  read: JsonRead;
}

// A probe answer made the profile in force, with the order its probe started in.
interface AppliedProbe {
  order: number;
  profile: ServerProfile;
}

export interface ClientCredentials {
  url: string;
  credential: TransportCredential;
}

export type WorktreeChoice = "main" | number;

const WORKTREE_HEADER = "x-metabase-worktree-id";
// The header names the main app `0`, whatever id the server's own row for it has.
const MAIN_APP_WORKTREE_HEADER_VALUE = "0";

type FetchBody = NonNullable<RequestInit["body"]>;

// One client's identity on the transport it shares: the name its requests carry, the worktree they
// work in, what cancels them, and the guards each passes before it is sent, outermost first.
interface ClientScope {
  userAgent: string;
  worktree: WorktreeChoice | null;
  signal: AbortSignal | undefined;
  guards: readonly RequestGuard[];
}

interface PreparedRequest {
  url: string;
  method: HttpMethod;
  headers: Headers;
  body: FetchBody | null;
  expectContentType: ExpectedContentType;
  retries: number;
  idempotent: boolean;
  timeoutMs: number;
  cancelSignal: AbortSignal;
  // What the caller named that the answer must not quote back, beside the credential and what the
  // body sends under secret-looking keys.
  secrets: readonly string[] | null;
}

interface ExecOutcome<T> {
  value: T;
  prepared: PreparedRequest;
}

// What an attempt makes of a response the server accepted. It runs inside the attempt, under the
// request's deadline, so a body that drops or stalls after the headers is resent and classified as
// a request that never answered would be. A read that hands the body on clears the deadline.
type ResponseRead<T> = (response: Response, deadline: Deadline) => Promise<T>;

export interface TextResponse {
  status: number;
  headers: Headers;
  url: string;
  text: string;
}

const keepResponse: ResponseRead<Response> = async (response) => response;

// A stream may run for as long as it keeps sending, so its deadline ends at the headers and
// `guardIdle` bounds the wait between chunks instead.
const releaseBody: ResponseRead<Response> = async (response, deadline) => {
  deadline.clear();
  return response;
};

const readText: ResponseRead<TextResponse> = async (response) => ({
  status: response.status,
  headers: response.headers,
  url: response.url,
  text: await response.text(),
});

export type ServerTagResolver = () => Promise<string | null>;

// A profile the caller already holds, so the client never asks the server what the caller can tell
// it. A `server` may be a cache that outlived an upgrade or a license change, so it chooses how a
// read is shaped but never decides a refusal: the client probes before judging by it. A
// `trustedServer` is one the caller probed itself for this client's lifetime and vouches for, so
// the client takes it as its own probe's answer and judges by it without asking again.
interface CachedServerOption {
  server?: ServerProfile;
  trustedServer?: never;
}

interface TrustedServerOption {
  trustedServer: ServerProfile;
  server?: never;
}

// `userAgent` is required so every request names the application making it: the wire identity is
// the caller's to declare, not something this layer invents on their behalf.
interface TransportSettings {
  userAgent: string;
  // The worktree every request works in, sent as `X-Metabase-Worktree-Id`. Left out or null, none is
  // named and the server decides: the worktree an admin checked out, else the main app. A server
  // without `remoteSyncWorktrees` ignores the header and works in the main app, so there a request
  // naming a worktree id is refused before it is sent, through `refuseBeforeSending`, while `main`
  // is what it works in anyway. The shared probe carries the root client's choice, never a derived
  // client's, and is never refused.
  worktree?: WorktreeChoice | null;
  fetchImpl?: typeof fetch;
  // Names the server in an HTTP error, and in a shape error read with no profile in force. Defaults
  // to the tag of the profile in force; a caller that resolves the tag some other way passes its
  // own. A shape error read under a profile names that profile, the one its reader was chosen for.
  getServerTag?: ServerTagResolver;
  refreshCredential?: CredentialRefresher;
  // Called with the answer of every probe this client applies and the profile derived from it, so a
  // caller that handed in a cached profile can keep its cache as current as the server's last
  // answer. An answer is applied unless a probe started after its own has been applied already, so
  // the hook never sees an older answer after a newer one, and an answer outliving a later probe
  // that failed still reaches it. It is called before the calls waiting on the probe resume and is
  // not awaited: a caller with slow work to do (a cache write) keeps the promise and settles it
  // itself, after `probesSettled` when it must see every call. A hook that throws fails the probe,
  // which is then not applied.
  onServerProbed?: (info: ServerInfo, profile: ServerProfile) => void;
  // When set, a refusal the client would make before sending, because its feature rules say the
  // server cannot serve the call as asked, is handed here instead of thrown and the call goes on,
  // for a caller that knows better than the rules: a backported feature, or a rule that is wrong.
  // A server that truly lacks the feature may then drop or rewrite what it does not support and
  // answer without saying so. A check whose profile cannot be had, the probe failing short of an
  // interrupt, is handed here as unverified and the call goes on unchecked. It is called once for
  // every feature a call lacks, or once for the check that could not run, and is not awaited; a
  // hook that throws fails the call with that error. Refusals that read the server's own state,
  // input the client rejects, and a refusal the server answers are never handed here.
  onPreflightSkipped?: (skipped: SkippedPreflight) => void;
  // Cancels every request this client makes; composed with the per-request `signal` and the
  // timeout. A process-level interrupt is the caller's to own and to hand over here.
  signal?: AbortSignal;
  // Shown every request this client sends, before it is sent, and may refuse it by throwing: what
  // it throws reaches the caller as thrown, never wrapped, and a probe it refuses before a check
  // the caller skips (`onPreflightSkipped`) fails that call rather than letting it go on unchecked.
  // A request sent again, a retry or the resend after a credential refresh, is not shown twice.
  guard?: RequestGuard;
}

// The error observer is the client's own: `createClient` shows it the errors its calls raise, and a
// bare transport carries none, so `createTransport` does not take one.
interface ClientSettings extends TransportSettings {
  // Shown every error a call on this client raises, before the caller sees it. It is not awaited.
  // It sees the original error even when an observer before it threw; the call then fails with the
  // error the first observer to throw threw.
  onError?: ErrorObserver;
}

export type TransportOptions = TransportSettings & (CachedServerOption | TrustedServerOption);

export type ClientOptions = ClientSettings & (CachedServerOption | TrustedServerOption);

// What a transport derived with `with` sets for itself. The user agent and the worktree replace
// their parent's, a null worktree naming none; the signal adds to its parent's, and the guard runs
// after its parent's.
export type DerivedTransportOptions = Partial<
  Pick<TransportSettings, "userAgent" | "worktree" | "signal" | "guard">
>;

// What a client derived with `with` sets for itself: what a derived transport sets, and an error
// observer that runs before its parent's.
export type DerivedClientOptions = Partial<
  Pick<ClientSettings, "userAgent" | "worktree" | "signal" | "guard" | "onError">
>;

export function createTransport(config: ClientCredentials, options: TransportOptions): Transport {
  const baseUrl = requestBase(normalizeUrl(config.url));
  const basePath = pathOfBase(baseUrl);
  assertCredentialHeaderSafe(config.credential);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  // The profile in force: the newest probe answer this client applied, else the one handed in.
  // Errors name it without awaiting a pending probe, because a shape error inside the probe would
  // wait on itself.
  let inForce: ServerProfile | null = options.trustedServer ?? options.server ?? null;
  // This client's newest probe started, in flight or settled, and dropped when it fails.
  let newest: Promise<Probed> | null = null;
  let probesStarted = 0;
  // A trusted profile stands as the answer of a probe started before any of this client's own.
  let applied: AppliedProbe | null =
    options.trustedServer === undefined ? null : { order: 0, profile: options.trustedServer };
  const inFlight = new Set<Promise<Probed>>();
  const getServerTag = options.getServerTag ?? (async () => tagOf(inForce));
  const rootScope: ClientScope = {
    userAgent: options.userAgent,
    worktree: checkedWorktree(options.worktree ?? null),
    signal: options.signal,
    guards: options.guard === undefined ? [] : [options.guard],
  };
  // What a guard threw, which is the caller's refusal and never the server out of reach, so a check
  // before the wire that would go on unchecked past a failed probe throws it as thrown.
  const guardRefusals = new WeakSet<object>();
  const refreshCredential = options.refreshCredential;
  let credential = config.credential;
  const knownSecrets = new Set(credentialSecrets(credential));
  const redactionContext: RedactionContext = { knownSecrets };

  // Single-flight: concurrent 401s (e.g. verify's parallel user+probe requests) must share one
  // refresh. The server rotates refresh tokens, so a second concurrent refresh would replay the
  // already-consumed token — which rotation reuse detection may answer by revoking the whole grant.
  let refreshInFlight: Promise<boolean> | null = null;

  function tryRefreshCredential(): Promise<boolean> {
    const refresh = refreshCredential;
    if (credential.kind !== "oauth" || refresh === undefined) {
      return Promise.resolve(false);
    }
    refreshInFlight ??= refreshOnce(refresh).finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  async function refreshOnce(refresh: CredentialRefresher): Promise<boolean> {
    const next = await refresh();
    if (next === null) {
      return false;
    }
    assertCredentialHeaderSafe(next);
    credential = next;
    for (const secret of credentialSecrets(next)) {
      knownSecrets.add(secret);
    }
    return true;
  }

  // Built when the error is, so a credential a refresh handed over while the request ran is masked,
  // and a request that succeeds never reads its body back.
  function redactionFor(prepared: PreparedRequest): RedactionContext {
    const fromBody = jsonBodySecrets(prepared);
    const sent = prepared.secrets === null ? fromBody : [...prepared.secrets, ...fromBody];
    if (sent.length === 0) {
      return redactionContext;
    }
    return { knownSecrets: new Set([...knownSecrets, ...sent]) };
  }

  async function attemptOnce<T>(
    prepared: PreparedRequest,
    attempt: number,
    read: ResponseRead<T>,
  ): Promise<RetryOutcome<T>> {
    const hasRetriesLeft = attempt < prepared.retries;
    const deadline = startDeadline(prepared.timeoutMs);
    const combined = combineAborts(deadline.signal, prepared.cancelSignal);

    let response: Response;
    try {
      // A redirect is reported as a failure, never followed, so a request reaches only the server the
      // client was configured with.
      response = await fetchImpl(prepared.url, {
        method: prepared.method,
        headers: prepared.headers,
        body: prepared.body,
        redirect: "manual",
        signal: combined,
      });
    } catch (error) {
      throwIfAborted(prepared.cancelSignal);
      // A dropped connection or a timeout says nothing about whether a write landed, and Metabase
      // has no idempotency keys to tell a replay from a first delivery, so only a method safe to
      // repeat is resent (`idempotent: true` opts a write in). A pooled connection the peer reaped
      // between requests reports the socket's age, not the server's health, so it earns one attempt
      // on a fresh socket even when the caller opted out of retries. A certificate the client will
      // not trust fails the same way on every attempt, so it is never resent.
      const isStaleSocketFirstTry = attempt === 0 && isConnectionClosed(error);
      const isResendable = prepared.idempotent && networkErrorKind(error) !== "tls";
      if (isResendable && (hasRetriesLeft || isStaleSocketFirstTry)) {
        return { kind: "retry", delayMs: backoffDelay({ attempt }) };
      }
      throw attemptFailure(error, prepared, deadline.signal);
    }

    // Retrying a POST whose response was lost double-creates: a status code is only grounds for
    // another attempt when the method is safe to repeat.
    const canRetryStatus = hasRetriesLeft && prepared.idempotent;
    if (!response.ok && isRetryableStatus(response.status) && canRetryStatus) {
      const retryAfter = response.headers.get("Retry-After");
      void response.body?.cancel().catch(() => undefined);
      return {
        kind: "retry",
        delayMs: backoffDelay({ attempt, retryAfterHeader: retryAfter }),
      };
    }

    if (!response.ok) {
      const rawBody = await readBodyForError(response);
      const serverTag = await getServerTag();
      throw new HttpError({
        status: response.status,
        statusText: response.statusText,
        method: prepared.method,
        url: prepared.url,
        responseHeaders: response.headers,
        rawBody,
        serverTag,
        credentialKind: credential.kind,
        redactionContext: redactionFor(prepared),
      });
    }

    assertContentType(response, prepared);
    try {
      return { kind: "success", value: await read(response, deadline) };
    } catch (error) {
      throwIfAborted(prepared.cancelSignal);
      if (prepared.idempotent && hasRetriesLeft) {
        return { kind: "retry", delayMs: backoffDelay({ attempt }) };
      }
      throw attemptFailure(error, prepared, deadline.signal);
    }
  }

  async function executeRaw<T>(prepared: PreparedRequest, read: ResponseRead<T>): Promise<T> {
    try {
      return await runWithRetries(
        (attempt) => attemptOnce(prepared, attempt, read),
        prepared.cancelSignal,
      );
    } catch (error) {
      // A cancellation during the backoff sleep surfaces as the timer's own rejection, which
      // carries none of the taxonomy; the signal's reason does.
      throwIfAborted(prepared.cancelSignal);
      throw error;
    }
  }

  async function executeWithAuthRefresh<T>(
    path: string,
    opts: TransportRequestOptions,
    scope: ClientScope,
    read: ResponseRead<T>,
  ): Promise<ExecOutcome<T>> {
    const prepared = prepare(path, opts, scope);
    const guarded: GuardedRequest = {
      method: prepared.method,
      path: sentPathBelow(basePath, prepared.url),
      readOnly: opts.readOnly ?? IDEMPOTENT_METHODS.has(prepared.method),
    };
    for (const guard of scope.guards) {
      try {
        passGuard(guard, guarded);
      } catch (refusal) {
        if (typeof refusal === "object" && refusal !== null) {
          guardRefusals.add(refusal);
        }
        throw refusal;
      }
    }
    try {
      return { value: await executeRaw(prepared, read), prepared };
    } catch (error) {
      if (error instanceof HttpError && error.status === UNAUTHORIZED_STATUS) {
        if (await tryRefreshCredential()) {
          const retried = prepare(path, opts, scope);
          return { value: await executeRaw(retried, read), prepared: retried };
        }
      }
      throw error;
    }
  }

  function prepare(
    path: string,
    opts: TransportRequestOptions,
    scope: ClientScope,
  ): PreparedRequest {
    const method = opts.method ?? DEFAULT_METHOD;
    const expectContentType = opts.expectContentType ?? "json";
    const url = buildUrl(baseUrl, path, opts.query);
    const headers = new Headers();
    const auth = credentialAuthHeader(credential);
    if (auth !== null) {
      headers.set(auth.name, auth.value);
    }
    headers.set("accept", acceptHeader(expectContentType));
    headers.set("user-agent", scope.userAgent);
    if (scope.worktree !== null) {
      headers.set(WORKTREE_HEADER, worktreeHeaderValue(scope.worktree));
    }
    let body: FetchBody | null = null;
    if (opts.body !== undefined && opts.body !== null) {
      if (typeof opts.body === "string" || opts.body instanceof URLSearchParams) {
        body = opts.body;
      } else if (opts.body instanceof FormData || opts.body instanceof ReadableStream) {
        body = opts.body;
      } else if (opts.body instanceof JsonText) {
        body = opts.body.text;
        headers.set("content-type", JSON_CONTENT_TYPE);
      } else if (opts.body instanceof Uint8Array) {
        body = opts.body;
        headers.set("content-type", OCTET_STREAM_CONTENT_TYPE);
      } else {
        body = JSON.stringify(opts.body);
        headers.set("content-type", JSON_CONTENT_TYPE);
      }
    }
    return {
      url,
      method,
      headers,
      body,
      expectContentType,
      retries: opts.retries ?? DEFAULT_MAX_RETRIES,
      idempotent: opts.idempotent ?? IDEMPOTENT_METHODS.has(method),
      timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      cancelSignal: combineAborts(opts.signal, scope.signal),
      secrets: opts.secrets ?? null,
    };
  }

  async function readJson(
    path: string,
    opts: TransportRequestOptions,
    scope: ClientScope,
  ): Promise<JsonRead> {
    // A resource chooses its reader by the profile in force just before it calls here, so a shape
    // error names that profile, whatever a probe settles while the request runs.
    const chosenFor = inForce;
    const { value, prepared } = await executeWithAuthRefresh(
      path,
      { ...opts, expectContentType: "json" },
      scope,
      readText,
    );
    return {
      text: value.text,
      context: {
        method: prepared.method,
        url: prepared.url,
        status: value.status,
        ...namingOf(chosenFor),
      },
    };
  }

  // With no profile in force, the tag is resolved only once a shape error asks for it.
  function namingOf(profile: ServerProfile | null): ServerNaming {
    if (profile === null) {
      return { getServerTag, serverSkew: null };
    }
    return { getServerTag: async () => profile.version.tag, serverSkew: profile.skew };
  }

  // Probes are ordered by when they started. An answer is applied, made the profile in force and
  // handed to the hook, unless a later-started probe has been applied already, so neither ever goes
  // back to an older answer, and an answer landing after a later probe failed still counts.
  async function runProbe(order: number, budget: ProbeOptions): Promise<Probed> {
    const read = await readJson(PROBE_PATH, probeBudget(budget), rootScope);
    const properties = await parseJsonResponse(read.text, SessionProperties, read.context);
    const info = serverInfoFromProperties(properties);
    const profile = createServerProfile(info);
    if (applied === null || applied.order < order) {
      options.onServerProbed?.(info, profile);
      applied = { order, profile };
      inForce = profile;
    }
    return { properties, profile, read };
  }

  // Only the newest probe started is shared with the calls that come after it. A failed one is
  // dropped, so the next call asks again rather than replaying one transient failure for the life
  // of the client, unless an applied answer stands in for it.
  function startProbe(budget: ProbeOptions): Promise<Probed> {
    probesStarted += 1;
    const probed = runProbe(probesStarted, budget);
    newest = probed;
    inFlight.add(probed);
    probed.then(
      () => {
        inFlight.delete(probed);
      },
      () => {
        inFlight.delete(probed);
        if (newest === probed) {
          newest = null;
        }
      },
    );
    return probed;
  }

  function appliedProfile(): ServerProfile | null {
    return applied === null ? null : applied.profile;
  }

  function verifying(): Promise<ServerProfile> {
    const settled = appliedProfile();
    if (newest === null && settled !== null) {
      return Promise.resolve(settled);
    }
    const probing = newest ?? startProbe({});
    return probing.then((probed) => probed.profile, fallBackTo(appliedProfile));
  }

  function profileInForce(): Promise<ServerProfile> {
    const current = inForce;
    if (current === null) {
      return verifying();
    }
    if (newest === null) {
      return Promise.resolve(current);
    }
    return newest.then(
      (probed) => probed.profile,
      fallBackTo(() => inForce),
    );
  }

  async function server(wait: WaitOptions = {}): Promise<ServerProfile> {
    throwIfAborted(wait.signal);
    return untilAborted(profileInForce(), wait.signal);
  }

  async function verifiedServer(wait: WaitOptions = {}): Promise<ServerProfile> {
    throwIfAborted(wait.signal);
    return untilAborted(verifying(), wait.signal);
  }

  async function probe<T extends SessionProperties>(
    reader: ZodType<T>,
    read: ProbeReadOptions = {},
  ): Promise<T> {
    const { signal, ...budget } = read;
    throwIfAborted(signal);
    const probed = await untilAborted(startProbe(budget), signal);
    // The body a reader rejects reported the server's version itself, so the error names that
    // version, not the profile in force before the probe: a reader is chosen by no profile, and a
    // cached one that predates an upgrade would pass the failure off as a read made under it.
    const context = { ...probed.read.context, ...namingOf(probed.profile) };
    return parseJsonResponse(probed.read.text, reader, context);
  }

  async function probesSettled(): Promise<void> {
    while (inFlight.size > 0) {
      await Promise.allSettled(inFlight);
    }
  }

  async function requireFeatures(
    features: readonly FeatureName[],
    wait: WaitOptions = {},
  ): Promise<void> {
    if (features.length === 0) {
      return;
    }
    const profile = await preflightServer(wait);
    if (profile === null) {
      return;
    }
    for (const failure of featureFailures(features, profile)) {
      refuseBeforeSending(new CapabilityError(failure));
    }
  }

  async function preflightServer(wait: WaitOptions = {}): Promise<ServerProfile | null> {
    try {
      return await verifiedServer(wait);
    } catch (error) {
      if (!isNonInterruptFailure(error) || refusedByGuard(error)) {
        throw error;
      }
      skipOrThrow({ kind: "unverified", failure: error });
      return null;
    }
  }

  function refusedByGuard(error: unknown): boolean {
    return typeof error === "object" && error !== null && guardRefusals.has(error);
  }

  function refuseBeforeSending(refusal: CapabilityError): void {
    skipOrThrow({ kind: "refused", refusal });
  }

  // The one decision whether the caller skips checks before the wire: `skipped` is handed to the
  // hook and the call goes on, or the error it carries is thrown.
  function skipOrThrow(skipped: SkippedPreflight): void {
    const hook = options.onPreflightSkipped;
    if (hook === undefined) {
      throw skippedError(skipped);
    }
    hook(skipped);
  }

  function scoped(scope: ClientScope): Transport {
    // A wait on the shared profile also ends with this client's signal.
    const within = <W extends WaitOptions>(wait: W): W =>
      scope.signal === undefined
        ? wait
        : { ...wait, signal: combineAborts(wait.signal, scope.signal) };
    // A server without worktrees ignores the header and works in the main app, so it would answer a
    // request naming a worktree id from the main app without a word. The probe reads through
    // `readJson` below these wrappers and is never checked, or it would wait on itself. A request
    // naming no worktree id is sent in the same tick it is asked for, as it would be without this.
    const namesWorktreeId = typeof scope.worktree === "number";
    const refuseOutsideWorktrees = async (opts: TransportRequestOptions | undefined) => {
      const profile = await preflightServer(within(waitOf(opts)));
      const failure = profile === null ? null : worktreeFailure(profile);
      if (failure !== null) {
        refuseBeforeSending(new CapabilityError(failure));
      }
    };
    return {
      server: async (wait = {}) => server(within(wait)),
      verifiedServer: async (wait = {}) => verifiedServer(within(wait)),
      probe: async (reader, read = {}) => probe(reader, within(read)),
      requireFeatures: async (features, wait = {}) => requireFeatures(features, within(wait)),
      preflightServer: async (wait = {}) => preflightServer(within(wait)),
      refuseBeforeSending,
      refusedByGuard,
      probesSettled,
      with: (derived) => scoped(derivedScope(scope, derived)),
      signal: scope.signal,
      worktree: scope.worktree,
      async requestRaw(path, opts) {
        if (namesWorktreeId) {
          await refuseOutsideWorktrees(opts);
        }
        const { value, prepared } = await executeWithAuthRefresh(
          path,
          opts ?? {},
          scope,
          keepResponse,
        );
        return withClassifiedBody(value, prepared);
      },
      async requestText(path, opts) {
        if (namesWorktreeId) {
          await refuseOutsideWorktrees(opts);
        }
        return (await executeWithAuthRefresh(path, opts ?? {}, scope, readText)).value;
      },
      async requestParsed(schema, path, opts) {
        if (namesWorktreeId) {
          await refuseOutsideWorktrees(opts);
        }
        const read = await readJson(path, opts ?? {}, scope);
        return parseJsonResponse(read.text, schema, read.context);
      },
      async requestJsonText(schema, path, opts) {
        if (namesWorktreeId) {
          await refuseOutsideWorktrees(opts);
        }
        const read = await readJson(path, opts ?? {}, scope);
        await parseJsonResponse(read.text, schema, read.context);
        return read.text;
      },
      async requestStream(path, opts) {
        if (namesWorktreeId) {
          await refuseOutsideWorktrees(opts);
        }
        const { value: response, prepared } = await executeWithAuthRefresh(
          path,
          { ...opts, expectContentType: opts?.expectContentType ?? "binary" },
          scope,
          releaseBody,
        );
        if (!response.body) {
          // The server answered, so nothing about the network failed.
          throw new ResponseShapeError("Response had no body to stream", {
            kind: "decoded",
            source: redactUrl(prepared.url),
            value: null,
          });
        }
        return guardIdle(response.body, {
          idleMs: prepared.timeoutMs,
          stalled: () =>
            new TimeoutError(`The response stopped arriving for ${prepared.timeoutMs}ms`, {
              kind: "http",
              method: prepared.method,
              url: redactUrl(prepared.url),
              timeoutMs: prepared.timeoutMs,
            }),
          failed: (error) => bodyFailure(error, prepared),
        });
      },
    };
  }

  return scoped(rootScope);
}

// A body `prepare` sent as JSON, a plain object or `JsonText`, is read back for the values it sends
// under secret-looking keys. Any other body is passed over unread.
function jsonBodySecrets(prepared: PreparedRequest): string[] {
  const isJson = prepared.headers.get("content-type") === JSON_CONTENT_TYPE;
  if (!isJson || typeof prepared.body !== "string") {
    return [];
  }
  const parsed = parseJsonResult(prepared.body, z.unknown());
  return parsed.ok ? bodySecrets(parsed.value) : [];
}

function requestTimedOut(prepared: PreparedRequest): TimeoutError {
  return new TimeoutError(`Request timed out after ${prepared.timeoutMs}ms`, {
    kind: "http",
    method: prepared.method,
    url: redactUrl(prepared.url),
    timeoutMs: prepared.timeoutMs,
  });
}

// Why an attempt failed without an answer: its own timeout, or the network.
function attemptFailure(
  error: unknown,
  prepared: PreparedRequest,
  timeoutSignal: AbortSignal,
): MetabaseError {
  if (timeoutSignal.aborted) {
    return requestTimedOut(prepared);
  }
  return buildNetworkError(error, prepared.method, prepared.url);
}

// A body that fails after the headers fails with the reason the request's signal aborted with, or
// with the socket's error, and is coded as the same failure before the headers would be.
function bodyFailure(error: unknown, prepared: PreparedRequest): MetabaseError {
  if (prepared.cancelSignal.aborted) {
    return abortReason(prepared.cancelSignal);
  }
  if (isTimeoutAbort(error)) {
    return requestTimedOut(prepared);
  }
  return buildNetworkError(error, prepared.method, prepared.url);
}

// The caller reads the body after the request has answered, so its failure is classified as
// `requestStream`'s is. A response built around another body takes no `url`, so the sent one is
// kept, and a status that carries no body is handed back as it is.
function withClassifiedBody(response: Response, prepared: PreparedRequest): Response {
  if (response.body === null || NULL_BODY_STATUSES.has(response.status)) {
    return response;
  }
  const classified = new Response(classifyBodyFailure(response.body, prepared), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
  Object.defineProperty(classified, "url", { value: response.url });
  return classified;
}

function classifyBodyFailure(
  body: ReadableStream<Uint8Array>,
  prepared: PreparedRequest,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        chunk = await reader.read();
      } catch (error) {
        controller.error(bodyFailure(error, prepared));
        return;
      }
      if (chunk.done) {
        controller.close();
        return;
      }
      controller.enqueue(chunk.value);
    },
    cancel: async (reason) => reader.cancel(reason),
  });
}

function derivedScope(parent: ClientScope, derived: DerivedTransportOptions): ClientScope {
  return {
    userAgent: derived.userAgent ?? parent.userAgent,
    worktree: derived.worktree === undefined ? parent.worktree : checkedWorktree(derived.worktree),
    signal:
      derived.signal === undefined ? parent.signal : combineAborts(derived.signal, parent.signal),
    guards: derived.guard === undefined ? parent.guards : [...parent.guards, derived.guard],
  };
}

// The server reads a worktree id as an integer and answers anything else as a worktree it lacks.
function checkedWorktree(choice: WorktreeChoice | null): WorktreeChoice | null {
  if (typeof choice === "number" && !(Number.isSafeInteger(choice) && choice > 0)) {
    throw new ConfigError(`A worktree is "main" or a positive integer id, not ${choice}.`);
  }
  return choice;
}

function worktreeHeaderValue(choice: WorktreeChoice): string {
  return choice === "main" ? MAIN_APP_WORKTREE_HEADER_VALUE : String(choice);
}

function waitOf(opts: TransportRequestOptions | undefined): WaitOptions {
  return opts?.signal === undefined ? {} : { signal: opts.signal };
}

// A guard that answers a promise decides nothing before the request is sent, so it refuses every
// request rather than let one through unjudged. Its promise is settled here, so a rejection it
// carries is not left unhandled.
function passGuard(guard: RequestGuard, request: GuardedRequest): void {
  const answer: unknown = guard(request);
  if (!isThenable(answer)) {
    return;
  }
  void Promise.resolve(answer).catch(() => undefined);
  throw new ConfigError(
    `A request guard answered a promise for ${request.method} ${request.path}. A guard runs synchronously and refuses a request by throwing.`,
  );
}

function skippedError(skipped: SkippedPreflight): MetabaseError {
  return skipped.kind === "refused" ? skipped.refusal : skipped.failure;
}

// A probe that fails is no reason to fail a call a profile already in hand can serve; an interrupt
// still ends the call, and so does the failure when there is no profile to fall back to.
function fallBackTo(fallback: () => ServerProfile | null): (error: unknown) => ServerProfile {
  return (error) => {
    const profile = fallback();
    if (profile !== null && isNonInterruptFailure(error)) {
      return profile;
    }
    throw error;
  };
}

function tagOf(profile: ServerProfile | null): string | null {
  return profile === null ? null : profile.version.tag;
}

// A Metabase served under a subpath (`https://my.org/metabase`) answers below it; at the host's root
// there is nothing to strip.
function pathOfBase(baseUrl: string): string {
  const pathname = new URL(baseUrl).pathname;
  return pathname === "/" ? "" : pathname;
}

// The path a guard judges is the one the request goes to, read back off the URL built for it: URL
// parsing resolves `..` and `%2e%2e` segments, so the path as the caller wrote it may name a route
// other than the one sent. A path that climbed above the base is shown whole.
function sentPathBelow(basePath: string, url: string): string {
  const pathname = new URL(url).pathname;
  return pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : pathname;
}

function absolutePath(path: string): string {
  return path.startsWith("/") ? path : `/${path}`;
}

function buildUrl(
  baseUrl: string,
  path: string,
  query: Record<string, QueryValue> | undefined,
): string {
  const target = new URL(baseUrl + absolutePath(path));
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined) {
        continue;
      }
      if (Array.isArray(value)) {
        for (const entry of value) {
          target.searchParams.append(key, String(entry));
        }
      } else {
        target.searchParams.append(key, String(value));
      }
    }
  }
  return target.toString();
}

function acceptHeader(expected: ExpectedContentType): string {
  if (expected === "json") {
    return JSON_CONTENT_TYPE;
  }
  if (expected === "text") {
    return "text/*";
  }
  return "*/*";
}

function assertContentType(response: Response, prepared: PreparedRequest): void {
  if (prepared.expectContentType === "binary") {
    return;
  }
  const contentType = response.headers.get("content-type");
  if (contentType === null) {
    throwContentTypeMismatch(response, prepared, prepared.expectContentType);
  }
  if (prepared.expectContentType === "json" && !contentType.includes(JSON_CONTENT_TYPE)) {
    throwContentTypeMismatch(response, prepared, "json");
  }
  if (prepared.expectContentType === "text" && !contentType.startsWith(TEXT_CONTENT_TYPE_PREFIX)) {
    throwContentTypeMismatch(response, prepared, "text");
  }
}

function throwContentTypeMismatch(
  response: Response,
  prepared: PreparedRequest,
  expected: ExpectedContentType,
): never {
  const actual = response.headers.get("content-type") ?? "no content-type";
  throw new HttpError({
    status: response.status,
    statusText: response.statusText,
    method: prepared.method,
    url: prepared.url,
    responseHeaders: response.headers,
    rawBody: null,
    overrideUserMessage: `Expected ${expected} response but got ${actual}`,
  });
}

async function readBodyForError(response: Response): Promise<string | null> {
  try {
    return (await readUpTo(response, ERROR_BODY_READ_BYTE_CAP)).toString("utf8");
  } catch (error) {
    return `[body read failed: ${errorMessage(error)}]`;
  }
}

// Stops reading at the cap and drops the rest of the stream, so a body of any size costs no more
// memory than the cap plus one chunk.
async function readUpTo(response: Response, byteCap: number): Promise<Buffer> {
  if (response.body === null) {
    return Buffer.alloc(0);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  while (byteLength < byteCap) {
    const chunk = await reader.read();
    if (chunk.done) {
      break;
    }
    chunks.push(chunk.value);
    byteLength += chunk.value.byteLength;
  }
  await reader.cancel();
  return Buffer.concat(chunks).subarray(0, byteCap);
}
