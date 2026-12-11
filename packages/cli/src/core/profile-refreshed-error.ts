import { type ErrorCategory, MetabaseError } from "@metabase/client/errors";

import type { RetrySafety } from "./auth/server-summary";

// A shape error raised under a cached profile that a fresh probe has since rewritten.
// The note is the CLI's own, so it travels beside the cause's message and leaves the client's detail
// as it was.
export class ProfileRefreshedError extends MetabaseError {
  readonly category: ErrorCategory;
  readonly isRetryable = false;
  readonly developerDetail: unknown;
  readonly note: string;
  readonly retry: RetrySafety;

  constructor(cause: MetabaseError, note: string, retry: RetrySafety) {
    super(cause.userMessage);
    this.name = "ProfileRefreshedError";
    this.category = cause.category;
    this.developerDetail = cause.developerDetail;
    this.note = note;
    this.retry = retry;
  }
}
