import { errorMessage } from "@metabase/client";

import { StageError } from "./stage";

const REDACTED = "<redacted>";

// Masks every secret in a text, the longest first, so a secret that holds another is masked whole.
export type Redactor = (text: string) => string;

export function redactorFor(secrets: readonly string[]): Redactor {
  const longestFirst = [...new Set(secrets)]
    .filter((secret) => secret !== "")
    .toSorted((a, b) => b.length - a.length);
  return (text) =>
    longestFirst.reduce((masked, secret) => masked.replaceAll(secret, REDACTED), text);
}

// The same failure with its message masked. It keeps no cause, whose text could hold a secret.
export function redactError(error: unknown, redact: Redactor): Error {
  const message = redact(errorMessage(error));
  return error instanceof StageError ? new StageError(error.stage, message) : new Error(message);
}
