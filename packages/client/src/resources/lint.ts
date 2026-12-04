import { LintReport } from "../domain/lint";
import type { RequestOptions, Transport } from "../http/transport";
import { explainer } from "../version/refusal";
import { postUntilDeadline } from "./post-until-deadline";

export function lintResource(transport: Transport) {
  const { explain } = explainer(transport, "lint");

  /**
   * Lint the instance's cards, transforms and segments, leaving out archived and Metabase-managed
   * content, for an admin. The server first runs the dependency analysis it still owes. `timeoutMs`
   * is the deadline across every attempt; an attempt that times out is resent.
   */
  async function report(options: RequestOptions = {}): Promise<LintReport> {
    // Safe to resend: the POST changes nothing but the analysis the server's jobs would run anyway,
    // and the server keeps running an abandoned attempt's analysis, which the resent POST waits for.
    return postUntilDeadline(transport, "/api/ee/lint", LintReport, options);
  }

  return { report: explain("report", report) };
}
