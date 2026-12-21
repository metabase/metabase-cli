import { ConfigError } from "@metabase/client/errors";
import { CapabilityError } from "@metabase/client/version/capability-error";

// The stable values of a failure's `code`, which the error guide lists for scripts to branch on.
export const ERROR_CODES = [
  "usage.unknown-command",
  "usage.unknown-flag",
  "usage.missing-argument",
  "usage.invalid-value",
  "usage.conflicting-flags",
  "auth.not-logged-in",
  "auth.rejected",
  "auth.forbidden",
  "auth.profile-refreshed",
  "auth.profile-refreshed-maybe-applied",
  "server.feature-missing",
  "server.version-too-old",
  "server.route-missing",
  "server.no-matching-sdk",
  "http.not-found",
  "http.conflict",
  "http.rate-limited",
  "http.redirect",
  "http.client-error",
  "http.server-error",
  "network.unreachable",
  "network.tls",
  "timeout",
  "environment.missing-tool",
  "environment.tool-failed",
  "environment.unwritable",
  "environment.not-ignored",
  "interrupted",
  "input.invalid",
  "response.unexpected-shape",
  "write.partial",
  "result.failed",
  "internal",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export class CodedConfigError extends ConfigError {
  readonly code: ErrorCode;
  readonly remedies: readonly string[];

  constructor(code: ErrorCode, message: string, remedies: readonly string[] = []) {
    super(message);
    this.code = code;
    this.remedies = remedies;
  }
}

// A command's own account of a capability refusal that none of the CLI's generic remedies helps.
// It stays a capability refusal, with its detail, and carries no remedy.
export class UnremediedCapabilityError extends CapabilityError {}
