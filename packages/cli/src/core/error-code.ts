import {
  ChainedRequestError,
  type MetabaseError,
  NetworkError,
  type NetworkErrorKind,
} from "@metabase/client/errors";
import {
  HttpError,
  type HttpErrorKind,
  INTERNAL_SERVER_ERROR_STATUS,
} from "@metabase/client/http/errors";
import { CapabilityError, type RequirementReason } from "@metabase/client/version/capability-error";

import { CodedConfigError, type ConfigErrorCode } from "../runtime/coded-config-error";
import { NpmRegistryError } from "./npm-registry";
import { ProfileRefreshedError } from "./profile-refreshed-error";

export type ErrorCode =
  | ConfigErrorCode
  | "auth.forbidden"
  | "auth.profile-refreshed"
  | "server.feature-missing"
  | "server.route-missing"
  | "server.version-too-old"
  | "http.not-found"
  | "http.conflict"
  | "http.rate-limited"
  | "http.redirect"
  | "http.client-error"
  | "http.server-error"
  | "interrupted"
  | "input.invalid"
  | "response.unexpected-shape"
  | "write.partial"
  | "result.failed"
  | "internal";

// No `default`: a new category, kind, or reason fails to compile until it has a code.
export function errorCodeFor(error: MetabaseError): ErrorCode {
  if (error instanceof ChainedRequestError) {
    return errorCodeFor(error.cause);
  }
  if (error instanceof ProfileRefreshedError) {
    return "auth.profile-refreshed";
  }
  switch (error.category) {
    case "config": {
      return error instanceof CodedConfigError ? error.code : "usage.invalid-value";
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

function httpCode(error: MetabaseError): ErrorCode {
  if (error instanceof HttpError) {
    return httpKindCode(error.kind, error.status);
  }
  if (error instanceof NpmRegistryError) {
    return httpStatusCode(error.developerDetail.status);
  }
  return "internal";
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
  return status >= INTERNAL_SERVER_ERROR_STATUS ? "http.server-error" : "http.client-error";
}

export function networkCode(kind: NetworkErrorKind): ConfigErrorCode {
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
    case "version-too-new":
    case "missing-token-feature":
    case "superseded-by-feature": {
      return "server.feature-missing";
    }
  }
}
