import { errorMessage, NetworkError, type NetworkErrorKind } from "../errors";

interface NetworkTarget {
  host: string;
  hostname: string;
}

const NETWORK_HINTS: Record<string, (target: NetworkTarget) => string> = {
  ECONNREFUSED: (t) =>
    `Connection refused by ${t.host} — is Metabase running and is the port correct?`,
  ENOTFOUND: (t) => `Host not found: ${t.hostname} — check the URL.`,
  EAI_AGAIN: (t) => `Could not resolve ${t.hostname} — check your network connection and the URL.`,
  ECONNRESET: (t) =>
    `Connection to ${t.host} was reset — the server may have closed it, or http/https may be mismatched.`,
  UND_ERR_SOCKET: (t) =>
    `Connection to ${t.host} was closed by the other side — a pooled connection or a proxy may have dropped it.`,
  EPIPE: (t) =>
    `Connection to ${t.host} closed while the request was still being written — the server or a proxy dropped it.`,
  ETIMEDOUT: (t) => `Connection to ${t.host} timed out — check the host, port, and your network.`,
};

// Codes that mean the socket went away, not that the server is unhealthy: a keep-alive connection
// idle-reaped by the peer surfaces here identically to one the server never accepted.
const CONNECTION_CLOSED_CODES: ReadonlySet<string> = new Set([
  "ECONNRESET",
  "UND_ERR_SOCKET",
  "EPIPE",
]);

const TLS_ERROR_CODES: ReadonlySet<string> = new Set([
  "EPROTO",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "CERT_HAS_EXPIRED",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

// Map a fetch transport failure (DNS, refused, reset, TLS) to a NetworkError with a host-aware
// hint. Shared by the typed client and the OAuth protocol boundary so both surface the same
// diagnostics instead of a bare `TypeError: fetch failed`.
export function buildNetworkError(error: unknown, method: string, url: string): NetworkError {
  const fallback = errorMessage(error);
  const code = failureCode(error);
  const target = networkTarget(url);
  const kind = networkErrorKind(error);
  return new NetworkError(networkMessage(code, kind, target, fallback), kind, {
    method,
    url,
    cause: code ?? fallback,
  });
}

// Tells a TLS failure from an unreachable host for any fetch, so a caller that phrases its own
// message for a host other than Metabase still reports the same kind.
export function networkErrorKind(error: unknown): NetworkErrorKind {
  const code = failureCode(error);
  return code !== null && TLS_ERROR_CODES.has(code) ? "tls" : "unreachable";
}

// A read cut off by the request's own `AbortSignal.timeout` rejects with the DOMException that
// signal aborts with.
export function isTimeoutAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "TimeoutError";
}

export function isConnectionClosed(error: unknown): boolean {
  const code = failureCode(error);
  return code !== null && CONNECTION_CLOSED_CODES.has(code);
}

function networkMessage(
  code: string | null,
  kind: NetworkErrorKind,
  target: NetworkTarget,
  fallback: string,
): string {
  if (code === null) {
    return `Could not reach Metabase: ${fallback}`;
  }
  if (kind === "tls") {
    return (
      `Could not reach Metabase: TLS error contacting ${target.host} (${code}) — ` +
      `the certificate could not be verified, or https:// was used against a plain-HTTP server. ` +
      `For a certificate the OS does not trust either, set NODE_EXTRA_CA_CERTS to its CA bundle.`
    );
  }
  const hint = NETWORK_HINTS[code];
  if (hint === undefined) {
    return `Could not reach Metabase: ${fallback} (${code})`;
  }
  return `Could not reach Metabase: ${hint(target)}`;
}

// Node wraps a transport failure in `TypeError: fetch failed` and carries the syscall code on
// `cause`; Bun rejects with a single error that carries `code` itself. Reading both keeps the
// classification runtime-independent.
function failureCode(error: unknown): string | null {
  const own = errorCode(error);
  if (own !== null) {
    return own;
  }
  return errorCode(error instanceof Error ? error.cause : undefined);
}

function errorCode(value: unknown): string | null {
  if (value instanceof Error && "code" in value && typeof value.code === "string") {
    return value.code;
  }
  return null;
}

function networkTarget(url: string): NetworkTarget {
  const parsed = new URL(url);
  return { host: parsed.host, hostname: parsed.hostname };
}
