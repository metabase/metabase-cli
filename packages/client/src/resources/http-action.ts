import { type HttpActionTestInput, HttpActionTestRun } from "../domain/http-action";
import type { RequestOptions, Transport } from "../http/transport";
import { explainer } from "../version/refusal";

// An action waits up to 30 seconds on its service and the test answers once that wait ends, so the
// call outlasts the transport's default.
const TEST_TIMEOUT_MS = 60_000;

export function httpActionResource(transport: Transport) {
  const { explain } = explainer(transport, "httpAction");

  /**
   * Run an HTTP action, the saved one with `action_id` or the draft `action`, with `parameters`, and
   * return the request as sent, the raw response and the result, or the error when the request
   * failed once rendered, with secrets masked. Superusers only. Every run calls the service: it
   * neither reads nor writes the result cache, and no rate limit applies.
   */
  async function test(
    params: HttpActionTestInput,
    options: RequestOptions = {},
  ): Promise<HttpActionTestRun> {
    return transport.requestParsed(HttpActionTestRun, "/api/ee/http-action/test", {
      timeoutMs: TEST_TIMEOUT_MS,
      ...options,
      method: "POST",
      body: params,
    });
  }

  return {
    test: explain("test", test),
  };
}
