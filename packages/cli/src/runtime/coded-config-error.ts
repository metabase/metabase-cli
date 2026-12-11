import { ConfigError } from "@metabase/client/errors";

export type ConfigErrorCode =
  | "usage.unknown-command"
  | "usage.unknown-flag"
  | "usage.missing-argument"
  | "usage.invalid-value"
  | "usage.conflicting-flags"
  | "auth.not-logged-in"
  | "auth.rejected"
  | "server.no-matching-sdk"
  | "network.unreachable"
  | "network.tls"
  | "timeout"
  | "environment.missing-tool";

export class CodedConfigError extends ConfigError {
  readonly code: ConfigErrorCode;

  constructor(code: ConfigErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
