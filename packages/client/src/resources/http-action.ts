import { type HttpActionTestInput, HttpActionTestRun } from "../domain/http-action";
import { HttpServiceFile, type HttpServiceGenerateInput } from "../domain/http-service";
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

  /**
   * The file of the service whose file text is `contents`, as Metabase writes it: its `path` in the
   * synced repository and its `contents`, those an export writes once an import reads `contents`.
   * It is checked as an import checks it, and so is every HTTP action of the instance that calls
   * the service, against the service as sent: a change that would break one is refused, naming it.
   * Nothing is saved. Superusers only.
   */
  async function generateService(
    params: HttpServiceGenerateInput,
    options: RequestOptions = {},
  ): Promise<HttpServiceFile> {
    return transport.requestParsed(HttpServiceFile, "/api/ee/http-action/generate-service", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  return {
    test: explain("test", test),
    generateService: explain("generateService", generateService),
  };
}
