import { ConfigError } from "@metabase/client/errors";

import { CodedConfigError, type ErrorCode } from "./coded-config-error";

// `code` is null for a refusal that is a plain `ConfigError`, whose code is left to the error mapping.
export interface Refusal {
  code: ErrorCode | null;
  message: string;
}

// The refusal `attempt` throws, for a test to assert whole.
export function refusalOf(attempt: () => unknown): Refusal {
  try {
    attempt();
  } catch (error) {
    if (error instanceof CodedConfigError) {
      return { code: error.code, message: error.message };
    }
    if (error instanceof ConfigError) {
      return { code: null, message: error.message };
    }
    throw error;
  }
  throw new Error("expected a ConfigError");
}
