import {
  ChainedRequestError,
  type MetabaseError,
  NetworkError,
  type NetworkErrorKind,
  PermissionError,
} from "@metabase/client/errors";
import {
  HttpError,
  type HttpErrorKind,
  INTERNAL_SERVER_ERROR_STATUS,
  isUnroutedAnswer,
  REQUEST_TIMEOUT_STATUS,
} from "@metabase/client/http/errors";
import { CapabilityError, type RequirementReason } from "@metabase/client/version/capability-error";
import { DefinitionsLoadError, NodeNotFoundError } from "@metabase/data-app/errors";

import { CodedConfigError, type ErrorCode } from "../runtime/coded-config-error";
import { NpmRegistryError } from "./npm-registry";
import { ProfileRefreshedError } from "./profile-refreshed-error";

const HTML_CONTENT_TYPE = "text/html";

// No `default`: a new category, kind, or reason fails to compile until it has a code.
export function errorCodeFor(error: MetabaseError): ErrorCode {
  if (error instanceof ChainedRequestError) {
    return errorCodeFor(error.cause);
  }
  // A profile the save could not update picks the same shape again, so a retry cannot help.
  if (error instanceof ProfileRefreshedError && error.profile === "current") {
    return error.retry === "safe"
      ? "auth.profile-refreshed"
      : "auth.profile-refreshed-maybe-applied";
  }
  switch (error.category) {
    case "config": {
      return configCode(error);
    }
    case "capability": {
      return error instanceof CapabilityError
        ? requirementCode(error.developerDetail.reason)
        : "internal";
    }
    case "network": {
      return error instanceof NetworkError ? networkCode(error.kind) : "internal";
    }
    case "http": {
      return httpCode(error);
    }
    case "validation": {
      return "input.invalid";
    }
    case "response-shape": {
      return "response.unexpected-shape";
    }
    case "timeout": {
      return "timeout";
    }
    case "partial-write": {
      return "write.partial";
    }
    case "abort": {
      return "interrupted";
    }
    case "failed": {
      return "result.failed";
    }
    case "internal":
    case "unknown": {
      return "internal";
    }
  }
}

function configCode(error: MetabaseError): ErrorCode {
  if (error instanceof CodedConfigError) {
    return error.code;
  }
  if (error instanceof NodeNotFoundError) {
    return "environment.missing-tool";
  }
  if (error instanceof DefinitionsLoadError) {
    return "environment.tool-failed";
  }
  return error instanceof PermissionError ? "auth.forbidden" : "usage.invalid-value";
}

function httpCode(error: MetabaseError): ErrorCode {
  if (error instanceof HttpError) {
    // A route can answer a missing row with a bare text 404, which the kind reads as unrouted. An
    // HTML 404 page is never Metabase's: it comes from a proxy or a wrong URL base.
    if (error.kind === "route-missing" && !isUnroutedAnswer(error)) {
      return isHtmlAnswer(error) ? "http.client-error" : "http.not-found";
    }
    return httpKindCode(error.kind, error.status);
  }
  if (error instanceof NpmRegistryError) {
    return httpStatusCode(error.developerDetail.status);
  }
  return "internal";
}

function isHtmlAnswer(error: HttpError): boolean {
  return (
    error.developerDetail.responseHeaders["content-type"]?.includes(HTML_CONTENT_TYPE) === true
  );
}

function httpKindCode(kind: HttpErrorKind, status: number): ErrorCode {
  switch (kind) {
    case "redirect": {
      return "http.redirect";
    }
    case "route-missing": {
      return "server.route-missing";
    }
    case "resource-missing": {
      return "http.not-found";
    }
    case "auth": {
      return "auth.rejected";
    }
    case "forbidden": {
      return "auth.forbidden";
    }
    case "conflict": {
      return "http.conflict";
    }
    case "rate-limit": {
      return "http.rate-limited";
    }
    case "server-error": {
      return "http.server-error";
    }
    case "generic": {
      return httpStatusCode(status);
    }
  }
}

function httpStatusCode(status: number): ErrorCode {
  // A 408 is a request the server timed out, which a later attempt can pass, as with a 504.
  if (status === REQUEST_TIMEOUT_STATUS) {
    return "timeout";
  }
  return status >= INTERNAL_SERVER_ERROR_STATUS ? "http.server-error" : "http.client-error";
}

function networkCode(kind: NetworkErrorKind): ErrorCode {
  switch (kind) {
    case "tls": {
      return "network.tls";
    }
    case "unreachable": {
      return "network.unreachable";
    }
  }
}

function requirementCode(reason: RequirementReason): ErrorCode {
  switch (reason) {
    case "version-too-old": {
      return "server.version-too-old";
    }
    case "route-missing": {
      return "server.route-missing";
    }
    // The server holds the newer feature and the call named the value it replaced, so the call is
    // what needs fixing.
    case "superseded-by-feature": {
      return "usage.invalid-value";
    }
    case "version-too-new":
    case "missing-token-feature": {
      return "server.feature-missing";
    }
  }
}
