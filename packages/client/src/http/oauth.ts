import { z } from "zod";

import { SessionProperties } from "../domain/session-properties";
import { JSON_CONTENT_TYPE, parseJsonResult } from "../json";
import { ConfigError, TimeoutError, ValidationError } from "../errors";
import { combineAborts, throwIfAborted } from "../signal";
import { assertEndpointOrigin, redactUrl, requestBase } from "../url";
import { PROBE_PATH, serverInfoFromProperties } from "../version/probe";
import { createServerProfile } from "../version/profile";

import { HttpError, isRedirectStatus, isRetryableStatus } from "./errors";
import { buildNetworkError, isTimeoutAbort } from "./network-error";
import { redactBody, type RedactionContext } from "./sanitize";

const DISCOVERY_PATH = "/.well-known/oauth-authorization-server";
const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded";
const OAUTH_TIMEOUT_MS = 30_000;

type OAuthMethod = "GET" | "POST";

interface OAuthRequest {
  url: string;
  method: OAuthMethod;
  userAgent: string;
  headers: Record<string, string>;
  body?: string | URLSearchParams;
  // What the body sends that the answer must not quote back: a code, a verifier, a token.
  secrets?: readonly string[];
  signal?: AbortSignal | undefined;
}

// Single fetch path for every OAuth protocol call: stamps the caller's user-agent, enforces the
// timeout, and maps transport failures to the same NetworkError/TimeoutError taxonomy as the typed
// client — so a refresh that can't reach the server surfaces a diagnostic instead of a bare
// `TypeError: fetch failed` that masks the original error. A redirect is reported, never followed:
// these calls go only to the endpoints discovery returned.
async function oauthFetch(request: OAuthRequest): Promise<Response> {
  const timeoutSignal = AbortSignal.timeout(OAUTH_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(request.url, {
      method: request.method,
      headers: { ...request.headers, "user-agent": request.userAgent },
      ...(request.body !== undefined ? { body: request.body } : {}),
      redirect: "manual",
      signal: combineAborts(timeoutSignal, request.signal),
    });
  } catch (error) {
    throwIfAborted(request.signal);
    if (timeoutSignal.aborted) {
      throw oauthTimedOut(request);
    }
    throw buildNetworkError(error, request.method, request.url);
  }
  if (isRedirectStatus(response.status)) {
    await response.body?.cancel().catch(() => undefined);
    throw new HttpError({
      status: response.status,
      statusText: response.statusText,
      method: request.method,
      url: request.url,
      responseHeaders: response.headers,
      rawBody: null,
    });
  }
  return response;
}

function oauthTimedOut(request: OAuthRequest): TimeoutError {
  return new TimeoutError(`OAuth request timed out after ${OAUTH_TIMEOUT_MS}ms`, {
    kind: "http",
    method: request.method,
    url: redactUrl(request.url),
    timeoutMs: OAUTH_TIMEOUT_MS,
  });
}

// The CLI always authorizes with the single full-access scope; it never requests anything narrower,
// so scope is a fixed constant rather than a per-call parameter.
export const OAUTH_SCOPE = "mb:full";

export const OAuthServerMetadata = z
  .object({
    issuer: z.string(),
    authorization_endpoint: z.string(),
    token_endpoint: z.string(),
    registration_endpoint: z.string().optional(),
    revocation_endpoint: z.string().optional(),
    scopes_supported: z.array(z.string()).optional(),
  })
  .loose();
export type OAuthServerMetadata = z.infer<typeof OAuthServerMetadata>;

export const RegisteredClient = z.object({ client_id: z.string() }).loose();
export type RegisteredClient = z.infer<typeof RegisteredClient>;

export const OAuthTokens = z
  .object({
    access_token: z.string(),
    token_type: z.string(),
    expires_in: z.number().int().optional(),
    refresh_token: z.string().optional(),
  })
  .loose();
export type OAuthTokens = z.infer<typeof OAuthTokens>;

const OAuthErrorBody = z
  .object({ error: z.string(), error_description: z.string().optional() })
  .loose();

export interface ClientRegistration {
  registrationEndpoint: string;
  redirectUri: string;
  clientName: string;
  userAgent: string;
  signal?: AbortSignal | undefined;
}

export interface CodeExchange {
  tokenEndpoint: string;
  code: string;
  redirectUri: string;
  clientId: string;
  codeVerifier: string;
  userAgent: string;
  signal?: AbortSignal | undefined;
}

export interface TokenRefresh {
  tokenEndpoint: string;
  refreshToken: string;
  clientId: string;
  userAgent: string;
}

export interface TokenRevocation {
  revocationEndpoint: string;
  token: string;
  clientId: string;
  userAgent: string;
}

// The request's signal also cuts off its body, so a read failing after an abort is the abort, and
// one failing after the timeout is the timeout. Only a body that arrived whole is the server's word.
async function readJson<T>(
  response: Response,
  schema: z.ZodType<T>,
  source: string,
  request: OAuthRequest,
): Promise<T> {
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    throwIfAborted(request.signal);
    if (isTimeoutAbort(error)) {
      throw oauthTimedOut(request);
    }
    throw buildNetworkError(error, request.method, request.url);
  }
  const parsed = parseJsonResult(text, schema);
  if (parsed.ok) {
    return parsed.value;
  }
  // The runtime's message for invalid JSON quotes the text around the fault, which can be a token.
  if (parsed.error instanceof ValidationError) {
    throw new ConfigError(`${source}: unexpected response shape`);
  }
  throw new ConfigError(`${source}: invalid JSON response`);
}

async function failure(
  response: Response,
  source: string,
  request: OAuthRequest,
): Promise<ConfigError | HttpError> {
  const rawBody = await response.text().catch(() => "");
  throwIfAborted(request.signal);
  const redactionContext: RedactionContext = { knownSecrets: new Set(request.secrets) };
  // Transient/server statuses (5xx, 429, 408) go through the HTTP taxonomy — retryable, exit 1 —
  // not ConfigError. A ConfigError from a refresh is read as a dead grant ("log in again"); a
  // token-endpoint blip must not be mistaken for one.
  if (isRetryableStatus(response.status)) {
    return new HttpError({
      status: response.status,
      statusText: response.statusText,
      method: request.method,
      url: request.url,
      responseHeaders: response.headers,
      rawBody,
      redactionContext,
    });
  }
  const parsed = parseJsonResult(redactBody(rawBody, redactionContext), OAuthErrorBody);
  if (parsed.ok) {
    const detail = parsed.value.error_description ?? parsed.value.error;
    return new ConfigError(`${source} failed (${response.status}): ${detail}`);
  }
  return new ConfigError(`${source} failed (${response.status})`);
}

// A form posted to the token endpoint, with the values of `params` its answer must not quote back.
interface FormPost {
  url: string;
  userAgent: string;
  params: Record<string, string>;
  secrets: readonly string[];
  signal?: AbortSignal | undefined;
}

async function postForm<T>(post: FormPost, schema: z.ZodType<T>, source: string): Promise<T> {
  const request: OAuthRequest = {
    url: post.url,
    method: "POST",
    userAgent: post.userAgent,
    headers: { "content-type": FORM_CONTENT_TYPE, accept: JSON_CONTENT_TYPE },
    body: new URLSearchParams(post.params),
    secrets: post.secrets,
    signal: post.signal,
  };
  const response = await oauthFetch(request);
  if (!response.ok) {
    throw await failure(response, source, request);
  }
  return readJson(response, schema, source, request);
}

// The release whose discovery first advertises the full-access scope; see `grantsFullAccessScope`.
export const OAUTH_MINIMUM_RELEASE = "v62.3.3";

export const OAUTH_UNSUPPORTED_MESSAGE = `this Metabase does not support OAuth login (requires Metabase ${OAUTH_MINIMUM_RELEASE} or newer)`;

// Pre-v60 Metabase answers the discovery path with the SPA shell (200 text/html) or a 404, so "no
// OAuth server" is any other non-2xx or non-JSON response. A redirect, a network-level failure and
// a transient status (5xx, 429, 408) throw: none says what the server supports.
// The well-known path is appended after any subpath (base + /.well-known/...), not inserted
// between host and path as RFC 8414 prescribes — Metabase routes it like /api/*, so a
// subpath-hosted instance serves discovery under its prefix.
async function fetchMetadata(
  baseUrl: string,
  userAgent: string,
  signal?: AbortSignal,
): Promise<OAuthServerMetadata | null> {
  const request: OAuthRequest = {
    url: `${requestBase(baseUrl)}${DISCOVERY_PATH}`,
    method: "GET",
    userAgent,
    headers: { accept: JSON_CONTENT_TYPE },
    signal,
  };
  const response = await oauthFetch(request);
  if (!response.ok && isRetryableStatus(response.status)) {
    throw await failure(response, "OAuth discovery", request);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || !contentType.includes("json")) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  return readJson(response, OAuthServerMetadata, "OAuth discovery", request);
}

// Pin every endpoint we will send secrets to back to the configured base URL's origin before any
// caller uses them, so a tampered discovery document can't redirect tokens to another host.
function pinEndpoints(metadata: OAuthServerMetadata, baseUrl: string): OAuthServerMetadata {
  assertEndpointOrigin(metadata.issuer, baseUrl, "issuer");
  assertEndpointOrigin(metadata.authorization_endpoint, baseUrl, "authorization endpoint");
  assertEndpointOrigin(metadata.token_endpoint, baseUrl, "token endpoint");
  if (metadata.registration_endpoint !== undefined) {
    assertEndpointOrigin(metadata.registration_endpoint, baseUrl, "registration endpoint");
  }
  if (metadata.revocation_endpoint !== undefined) {
    assertEndpointOrigin(metadata.revocation_endpoint, baseUrl, "revocation endpoint");
  }
  return metadata;
}

// Discovery advertises the full-access scope from the v62 patch that introduced it through v63;
// v60, v61 and the earlier v62 patches serve an OAuth server for the agent API only, and v64 keeps
// the scope out of `scopes_supported` on purpose while still granting it. A v62 major cannot say
// which side of that patch it is on, so a discovery document that names the scope settles it, and
// only one that does not falls back to the version, read from the properties endpoint, which
// answers without a credential.
async function grantsFullAccessScope(
  metadata: OAuthServerMetadata,
  baseUrl: string,
  userAgent: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (metadata.scopes_supported?.includes(OAUTH_SCOPE) === true) {
    return true;
  }
  const request: OAuthRequest = {
    url: `${requestBase(baseUrl)}${PROBE_PATH}`,
    method: "GET",
    userAgent,
    headers: { accept: JSON_CONTENT_TYPE },
    signal,
  };
  const response = await oauthFetch(request);
  if (!response.ok) {
    throw await failure(response, "Server properties", request);
  }
  const properties = await readJson(response, SessionProperties, "Server properties", request);
  const profile = createServerProfile(serverInfoFromProperties(properties));
  return profile.features.oauthFullAccessScopeUnadvertised;
}

// The discovery document when the server can log a client in to the whole REST API, else null.
export async function tryDiscoverMetadata(
  baseUrl: string,
  userAgent: string,
  signal?: AbortSignal,
): Promise<OAuthServerMetadata | null> {
  const metadata = await fetchMetadata(baseUrl, userAgent, signal);
  if (metadata === null || !(await grantsFullAccessScope(metadata, baseUrl, userAgent, signal))) {
    return null;
  }
  return pinEndpoints(metadata, baseUrl);
}

export async function discoverLoginMetadata(
  baseUrl: string,
  userAgent: string,
  signal?: AbortSignal,
): Promise<OAuthServerMetadata> {
  const metadata = await tryDiscoverMetadata(baseUrl, userAgent, signal);
  if (metadata === null) {
    throw new ConfigError(OAUTH_UNSUPPORTED_MESSAGE);
  }
  return metadata;
}

// For a grant already held: the server that issued it needs no second look at what it supports.
export async function discoverMetadata(
  baseUrl: string,
  userAgent: string,
): Promise<OAuthServerMetadata> {
  const metadata = await fetchMetadata(baseUrl, userAgent);
  if (metadata === null) {
    throw new ConfigError(OAUTH_UNSUPPORTED_MESSAGE);
  }
  return pinEndpoints(metadata, baseUrl);
}

export async function registerClient(input: ClientRegistration): Promise<RegisteredClient> {
  const request: OAuthRequest = {
    url: input.registrationEndpoint,
    method: "POST",
    userAgent: input.userAgent,
    headers: { "content-type": JSON_CONTENT_TYPE, accept: JSON_CONTENT_TYPE },
    body: JSON.stringify({
      application_type: "native",
      client_name: input.clientName,
      redirect_uris: [input.redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: OAUTH_SCOPE,
    }),
    signal: input.signal,
  };
  const response = await oauthFetch(request);
  if (!response.ok) {
    throw await failure(response, "OAuth client registration", request);
  }
  return readJson(response, RegisteredClient, "OAuth client registration", request);
}

export function exchangeCode(input: CodeExchange): Promise<OAuthTokens> {
  return postForm(
    {
      url: input.tokenEndpoint,
      userAgent: input.userAgent,
      params: {
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: input.redirectUri,
        client_id: input.clientId,
        code_verifier: input.codeVerifier,
      },
      secrets: [input.code, input.codeVerifier],
      signal: input.signal,
    },
    OAuthTokens,
    "OAuth token exchange",
  );
}

export function refreshTokens(input: TokenRefresh): Promise<OAuthTokens> {
  return postForm(
    {
      url: input.tokenEndpoint,
      userAgent: input.userAgent,
      params: {
        grant_type: "refresh_token",
        refresh_token: input.refreshToken,
        client_id: input.clientId,
      },
      secrets: [input.refreshToken],
    },
    OAuthTokens,
    "OAuth token refresh",
  );
}

export async function revokeToken(input: TokenRevocation): Promise<void> {
  const request: OAuthRequest = {
    url: input.revocationEndpoint,
    method: "POST",
    userAgent: input.userAgent,
    headers: { "content-type": FORM_CONTENT_TYPE },
    body: new URLSearchParams({ token: input.token, client_id: input.clientId }),
    secrets: [input.token],
  };
  const response = await oauthFetch(request);
  if (!response.ok) {
    throw await failure(response, "OAuth token revocation", request);
  }
  // Drain the (ignored) success body so the socket is released and can't delay process exit.
  await response.body?.cancel().catch(() => undefined);
}
