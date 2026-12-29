import { z } from "zod";

import {
  ConfigError,
  errorMessage,
  MetabaseError,
  NetworkError,
  ResponseShapeError,
  TimeoutError,
} from "@metabase/client/errors";
import { networkErrorKind } from "@metabase/client/http/errors";
import { parseJsonResult } from "@metabase/client/json";
import { combineAborts, throwIfAborted } from "@metabase/client/signal";
import { displayUrl, normalizeUrl } from "@metabase/client/url";

import { SemverString } from "./semver";
import { atPastHostRefusal } from "./userinfo";

export const DEFAULT_REGISTRY = "https://registry.npmjs.org";
const DEFAULT_TIMEOUT_MS = 15_000;
const ERROR_BODY_BYTE_CAP = 8 * 1024;

// npm accepts only a valid version as a dist-tag's target, so every tag reads as one.
const NpmDistTags = z
  .object({
    latest: SemverString,
  })
  .catchall(SemverString);
export type NpmDistTags = z.infer<typeof NpmDistTags>;

// The registry's own refusal, `{ "error": "Not found" }`.
const NpmErrorBody = z.object({ error: z.string() }).loose();

interface NpmRegistryErrorDetail {
  status: number;
  url: string;
  rawBody: string | null;
}

// Kept apart from `HttpError`, whose wording and remedies speak of the Metabase the CLI is connected
// to, so a registry failure never reads as that server's.
export class NpmRegistryError extends MetabaseError {
  readonly category = "http";
  readonly isRetryable = false;
  readonly developerDetail: NpmRegistryErrorDetail;

  constructor(detail: NpmRegistryErrorDetail) {
    super(registryErrorMessage(detail));
    this.name = "NpmRegistryError";
    this.developerDetail = detail;
  }
}

function registryErrorMessage({ status, url, rawBody }: NpmRegistryErrorDetail): string {
  const answered = `npm registry answered HTTP ${status} for GET ${url}`;
  if (rawBody === null) {
    return answered;
  }
  const said = parseJsonResult(rawBody, NpmErrorBody);
  return said.ok ? `${answered}: ${said.value.error}` : answered;
}

export interface FetchDistTagsOptions {
  userAgent: string;
  registry?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function fetchNpmDistTags(
  packageName: string,
  opts: FetchDistTagsOptions,
): Promise<NpmDistTags> {
  const registry = opts.registry ?? DEFAULT_REGISTRY;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const url = buildDistTagsUrl(registry, packageName);
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combined = combineAborts(timeoutSignal, opts.signal);
  // The signal also cuts off the body, so a read that fails after the headers fails as the request.
  const requestFailure = (error: unknown): MetabaseError => {
    throwIfAborted(opts.signal);
    if (timeoutSignal.aborted) {
      return new TimeoutError(`npm registry request timed out after ${timeoutMs}ms`, {
        kind: "http",
        method: "GET",
        url,
        timeoutMs,
      });
    }
    const cause = errorMessage(error);
    return new NetworkError(`could not reach npm registry: ${cause}`, networkErrorKind(error), {
      method: "GET",
      url,
      cause,
    });
  };

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      headers: { accept: "application/json", "user-agent": opts.userAgent },
      signal: combined,
    });
  } catch (error) {
    throw requestFailure(error);
  }

  if (!response.ok) {
    throw new NpmRegistryError({
      status: response.status,
      url,
      rawBody: await readErrorBody(response),
    });
  }

  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    throw requestFailure(error);
  }
  return parseDistTags(text, url);
}

// An answer that is not the dist-tags document comes from whatever answers at the registry URL, a
// proxy, a captive portal or a wrong `--registry`, so it is the answer's fault, not the call's.
function parseDistTags(text: string, url: string): NpmDistTags {
  const parsed = parseJsonResult(text, NpmDistTags, { source: url });
  if (parsed.ok) {
    return parsed.value;
  }
  throw new ResponseShapeError(parsed.error.message, {
    kind: "decoded",
    source: url,
    value: null,
  });
}

function buildDistTagsUrl(registry: string, packageName: string): string {
  const base = registryBase(registry);
  // npm convention: keep `@` literal in the scope, encode only the `/` separator.
  const encoded = packageName.replace("/", "%2F");
  return `${base}/-/package/${encoded}/dist-tags`;
}

// The registry's URL without its userinfo, which is a password and which fetch refuses to send, and
// without a query or fragment, which a path appended to it would land in. No request or error can
// then hold the password. The `@` check reads only positions, so it runs before the client parses the
// URL. The client's own refusal quotes none of the URL and opens with "URL", which alone would read
// as the Metabase URL's.
function registryBase(registry: string): string {
  const refusal = atPastHostRefusal(registry);
  if (refusal !== null) {
    throw new ConfigError(`npm registry URL is not valid: ${refusal}`);
  }
  try {
    return displayUrl(normalizeUrl(registry));
  } catch (error) {
    if (error instanceof ConfigError) {
      throw new ConfigError(`npm registry ${error.message}`);
    }
    throw error;
  }
}

async function readErrorBody(response: Response): Promise<string | null> {
  try {
    const text = await response.text();
    return text.slice(0, ERROR_BODY_BYTE_CAP);
  } catch (error) {
    return `[body read failed: ${errorMessage(error)}]`;
  }
}
