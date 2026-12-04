import type { ZodType } from "zod";

import { TimeoutError } from "../errors";
import type { RequestOptions, Transport } from "../http/transport";
import { combineAborts, throwIfAborted } from "../signal";

// Some endpoints run work the server still owes before they answer, which can take many minutes,
// and send nothing until then. Node fails a request whose headers take longer than its limit, so
// each attempt gives up just before it and the loop resends, until the deadline.
const NODE_HEADERS_TIMEOUT_MS = 300_000;
const ATTEMPT_BUFFER_MS = 10_000;
const ATTEMPT_TIMEOUT_MS = NODE_HEADERS_TIMEOUT_MS - ATTEMPT_BUFFER_MS;
const DEFAULT_DEADLINE_MS = 30 * 60_000;

/**
 * POST `path` with no body and read the answer with `schema`, resending an attempt that times out
 * until `options.timeoutMs` (30 minutes when left out) has passed across every attempt. Only for an
 * endpoint where the server keeps doing an abandoned attempt's work and a resent POST waits for it,
 * then answers.
 */
export async function postUntilDeadline<T>(
  transport: Transport,
  path: string,
  schema: ZodType<T>,
  options: RequestOptions = {},
): Promise<T> {
  const deadlineMs = options.timeoutMs ?? DEFAULT_DEADLINE_MS;
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = combineAborts(options.signal, deadline);
  let attempts = 0;
  while (true) {
    attempts += 1;
    try {
      return await transport.requestParsed(schema, path, {
        ...options,
        method: "POST",
        idempotent: true,
        // This loop resends a timeout; transport retries would multiply its attempts. The transport
        // still resends a first try whose connection was closed, which the deadline ends as well.
        retries: 0,
        signal,
        timeoutMs: ATTEMPT_TIMEOUT_MS,
      });
    } catch (error) {
      throwIfAborted(options.signal);
      if (deadline.aborted) {
        throw new TimeoutError(`Request timed out after ${deadlineMs}ms`, {
          kind: "polling",
          timeoutMs: deadlineMs,
          attempts,
        });
      }
      if (!(error instanceof TimeoutError)) {
        throw error;
      }
    }
  }
}
