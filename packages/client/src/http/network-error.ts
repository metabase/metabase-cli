import { errorMessage, NetworkError, type NetworkErrorKind } from "../errors";
import { redactUrl } from "../url";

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

// Node names a failed certificate check from a closed list and reports any other verify failure as
// `UNSPECIFIED`. The `CERT` marker catches most of that list; this set holds the rest of it, and
// `EPROTO` for a handshake that never got as far as a certificate.
const TLS_ERROR_CODES: ReadonlySet<string> = new Set([
  "EPROTO",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY",
  "UNABLE_TO_GET_CRL",
  "UNABLE_TO_DECRYPT_CRL_SIGNATURE",
  "CRL_SIGNATURE_FAILURE",
  "CRL_NOT_YET_VALID",
  "CRL_HAS_EXPIRED",
  "ERROR_IN_CRL_LAST_UPDATE_FIELD",
  "ERROR_IN_CRL_NEXT_UPDATE_FIELD",
  "OUT_OF_MEM",
  "INVALID_CA",
  "PATH_LENGTH_EXCEEDED",
  "INVALID_PURPOSE",
  "HOSTNAME_MISMATCH",
  "UNSPECIFIED",
]);
const TLS_CODE_MARKER = "CERT";
const TLS_CODE_PREFIXES: readonly string[] = ["ERR_TLS_", "ERR_SSL_"];

// Map a fetch transport failure (DNS, refused, reset, TLS) to a NetworkError with a host-aware
// hint. Shared by the typed client and the OAuth protocol boundary so both surface the same
// diagnostics instead of a bare `TypeError: fetch failed`.
export function buildNetworkError(error: unknown, method: string, url: string): NetworkError {
  const shownUrl = redactUrl(url);
  // The runtime's own message can quote the URL it was handed whole, userinfo and all. Replaced
  // through a function, so a `$&` in the URL's path is kept as written, not read as a pattern.
  const fallback = errorMessage(error).replaceAll(url, () => shownUrl);
  const code = failureCode(error);
  const target = networkTarget(url);
  const kind = networkErrorKind(error);
  return new NetworkError(networkMessage(code, kind, target, fallback), kind, {
    method,
    url: shownUrl,
    cause: code ?? fallback,
  });
}

// Tells a TLS failure from an unreachable host for any fetch, so a caller that phrases its own
// message for a host other than Metabase still reports the same kind.
export function networkErrorKind(error: unknown): NetworkErrorKind {
  const code = failureCode(error);
  return code !== null && isTlsCode(code) ? "tls" : "unreachable";
}

function isTlsCode(code: string): boolean {
  return (
    TLS_ERROR_CODES.has(code) ||
    code.includes(TLS_CODE_MARKER) ||
    TLS_CODE_PREFIXES.some((prefix) => code.startsWith(prefix))
  );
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
