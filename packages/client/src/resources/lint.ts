import { LintReport } from "../domain/lint";
import { TimeoutError } from "../errors";
import type { RequestOptions, Transport } from "../http/transport";
import { combineAborts, throwIfAborted } from "../signal";
import { explainer } from "../version/refusal";

// The server runs the analysis it still owes before it answers, which on a freshly imported
// instance can take many minutes, and it sends nothing until then. Node fails a request whose
// headers take longer than its limit, so each attempt gives up just before it and the loop resends,
// until the deadline. The server keeps running an abandoned attempt's analysis; the resent POST
// waits for it, then answers.
const NODE_HEADERS_TIMEOUT_MS = 300_000;
const ATTEMPT_BUFFER_MS = 10_000;
const ATTEMPT_TIMEOUT_MS = NODE_HEADERS_TIMEOUT_MS - ATTEMPT_BUFFER_MS;
const REPORT_DEADLINE_MS = 30 * 60_000;

export function lintResource(transport: Transport) {
  const { explain } = explainer(transport, "lint");

  /**
   * Lint the instance's cards, transforms and segments, leaving out archived and Metabase-managed
   * content, for an admin. The server first runs the dependency analysis it still owes. `timeoutMs`
   * is the deadline across every attempt; an attempt that times out is resent.
   */
  async function report(options: RequestOptions = {}): Promise<LintReport> {
    const deadlineMs = options.timeoutMs ?? REPORT_DEADLINE_MS;
    const deadline = AbortSignal.timeout(deadlineMs);
    const signal = combineAborts(options.signal, deadline);
    let attempts = 0;
    while (true) {
      attempts += 1;
      try {
        return await transport.requestParsed(LintReport, "/api/ee/lint", {
          ...options,
          method: "POST",
          readOnly: true,
          // Safe to resend: the POST changes nothing but the analysis the server's jobs would run anyway.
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

  return { report: explain("report", report) };
}
